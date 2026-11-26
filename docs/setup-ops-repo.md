# ตั้งค่า private repo `wattcafe-ops` สำหรับ backup ฐานข้อมูล

เอกสารนี้พาสร้าง repo ส่วนตัวสำหรับรัน backup รายวันแยกจาก repo แอป โดยไม่ให้ไฟล์ dump หรือ credential ปนกับ repo ที่ใช้โชว์ใน portfolio

- ใช้เวลา 20–30 นาที
- ค่าใช้จ่าย 0 บาท (R2 free 10 GB + GitHub Free 2,000 Actions minutes/เดือน สำหรับ private repo)
- ทำครั้งเดียว แล้ว workflow จะรันเองทุกวัน

> เอกสารนี้ไม่มีค่าจริงใด ๆ ห้ามพิมพ์ token, รหัสผ่าน, หรือ key ลงในไฟล์นี้หรือไฟล์ใน repo
> ค่าจริงใส่ใน GitHub UI เท่านั้น

---

## 0. ภาพรวมและเหตุผล

| repo           | visibility         | เก็บอะไร                             |
| -------------- | ------------------ | ------------------------------------ |
| `wattcafe-pos` | public (portfolio) | โค้ดแอป, migration, เอกสาร           |
| `wattcafe-ops` | **private**        | workflow backup, README วิธี restore |

เหตุผลที่แยก:

- ไฟล์ dump มีข้อความลูกค้าและข้อมูลออเดอร์ จึงห้ามอยู่ใน public repo
- public repo ถูกปิด scheduled workflow อัตโนมัติเมื่อไม่มี activity 60 วัน — private repo ไม่โดนกฎนี้
- secret ไม่ข้าม repo ดังนั้น ops repo ต้องมี secret ของตัวเอง

> ถ้าใช้ GitHub Free: **environment secrets ใช้ได้เฉพาะ public repo** ดังนั้น ops repo (private) ต้องใช้ **repository secrets** ตามเอกสารนี้

### ค่าที่ต้องเตรียม

| ค่า                    | ได้จาก                                                              |
| ---------------------- | ------------------------------------------------------------------- |
| `PROJECT_REF`          | URL ของโปรเจกต์ Supabase `dashboard/project/<ref>`                  |
| `DB_PASSWORD`          | รหัสฐานข้อมูลที่ตั้งตอนสร้างโปรเจกต์ (ถ้าลืมให้ reset ใน Dashboard) |
| `R2_ACCOUNT_ID`        | Cloudflare Dashboard → R2 → Overview                                |
| `R2_BUCKET`            | ชื่อ bucket ที่จะสร้าง เช่น `wattcafe-backups`                      |
| `R2_ENDPOINT`          | `https://<R2_ACCOUNT_ID>.r2.cloudflarestorage.com`                  |
| `R2_ACCESS_KEY_ID`     | R2 API token ที่สร้างในข้อ 4                                        |
| `R2_SECRET_ACCESS_KEY` | R2 API token ที่สร้างในข้อ 4                                        |

---

## 1. สร้าง repo private

- [ ] เปิด https://github.com/new
- [ ] **Owner** เลือกบัญชีของคุณ
- [ ] **Repository name** ใส่ `wattcafe-ops`
- [ ] **Visibility** เลือก **Private**
- [ ] ติ๊ก **Add a README file**
- [ ] กด **Create repository**
- [ ] เปิดหน้า repo แล้วตรวจว่ามีป้าย **Private** มุมซ้ายบน

### clone ลงเครื่อง

- [ ] เปิด PowerShell แล้วรัน

```powershell
cd C:\CodingPracticing
git clone https://github.com/<GITHUB_USER>/wattcafe-ops.git
cd wattcafe-ops
git status
```

- [ ] ตรวจว่า `git status` ทำงานและ branch คือ `main`

---

## 2. สร้างไฟล์ใน repo

### 2.1 `.github/workflows/backup.yml`

- [ ] สร้างโฟลเดอร์ `.github\workflows`
- [ ] สร้างไฟล์ `.github\workflows\backup.yml` แล้ววางเนื้อหานี้

```yaml
name: Database backup

on:
  schedule:
    # 01:00 Asia/Bangkok = 18:00 UTC ของวันก่อนหน้า
    - cron: "0 18 * * *"
  workflow_dispatch:

permissions:
  contents: read

concurrency:
  group: db-backup
  cancel-in-progress: false

jobs:
  backup:
    runs-on: ubuntu-latest
    timeout-minutes: 20

    # ถ้าใช้ GitHub Pro/Team และสร้าง environment ชื่อ backup แล้ว
    # ให้เปิดบรรทัดล่างและย้าย secret ไปไว้ที่ environment นั้น
    # environment: backup

    env:
      SUPABASE_ACCESS_TOKEN: ${{ secrets.SUPABASE_ACCESS_TOKEN }}
      SUPABASE_DB_PASSWORD: ${{ secrets.SUPABASE_DB_PASSWORD }}
      SUPABASE_PROJECT_REF: ${{ vars.SUPABASE_PROJECT_REF }}
      R2_ENDPOINT: ${{ vars.R2_ENDPOINT }}
      R2_BUCKET: ${{ vars.R2_BUCKET }}
      AWS_ACCESS_KEY_ID: ${{ secrets.R2_ACCESS_KEY_ID }}
      AWS_SECRET_ACCESS_KEY: ${{ secrets.R2_SECRET_ACCESS_KEY }}
      AWS_DEFAULT_REGION: auto

    steps:
      - name: Install Supabase CLI 2.122.0
        run: |
          set -euo pipefail
          version="2.122.0"
          curl -fsSL -o /tmp/supabase.tar.gz \
            "https://github.com/supabase/cli/releases/download/v${version}/supabase_${version}_linux_amd64.tar.gz"
          tar -xzf /tmp/supabase.tar.gz -C /tmp supabase
          sudo install -m 0755 /tmp/supabase /usr/local/bin/supabase
          supabase --version

      - name: Link project
        run: |
          set -euo pipefail
          if [ ! -f supabase/config.toml ]; then supabase init; fi
          supabase link --project-ref "$SUPABASE_PROJECT_REF"

      - name: Dump schema and data
        run: |
          set -euo pipefail
          mkdir -p out
          supabase db dump --linked -f out/schema.sql
          supabase db dump --linked --data-only -f out/data.sql

      - name: Verify dump
        run: |
          set -euo pipefail
          test -s out/schema.sql
          test -s out/data.sql
          grep -q '"public"."messages"' out/schema.sql
          grep -q 'record_incoming_message' out/schema.sql
          if ! grep -q 'INSERT INTO "public"."messages"' out/data.sql; then
            echo "::warning::ไม่มีแถวใน public.messages (ตารางว่าง หรือ dump ไม่มีข้อมูล)"
          fi
          wc -c out/schema.sql out/data.sql

      - name: Archive
        run: |
          set -euo pipefail
          stamp="$(date -u +%Y-%m-%dT%H%M%SZ)"
          echo "STAMP=$stamp" >> "$GITHUB_ENV"
          tar -czf "backup-$stamp.tar.gz" -C out schema.sql data.sql
          sha256sum "backup-$stamp.tar.gz" > "backup-$stamp.tar.gz.sha256"
          cat "backup-$stamp.tar.gz.sha256"

      - name: Upload to R2
        run: |
          set -euo pipefail
          key="wattcafe/$(date -u +%Y/%m)/backup-$STAMP.tar.gz"
          aws s3 cp "backup-$STAMP.tar.gz" "s3://$R2_BUCKET/$key" \
            --endpoint-url "$R2_ENDPOINT" --only-show-errors
          aws s3 cp "backup-$STAMP.tar.gz.sha256" "s3://$R2_BUCKET/$key.sha256" \
            --endpoint-url "$R2_ENDPOINT" --only-show-errors
          aws s3api head-object --bucket "$R2_BUCKET" --key "$key" \
            --endpoint-url "$R2_ENDPOINT" > /dev/null
          echo "uploaded s3://$R2_BUCKET/$key"

      - name: Cleanup
        if: always()
        run: rm -f backup-*.tar.gz backup-*.tar.gz.sha256
```

### 2.2 `.gitignore`

- [ ] สร้างไฟล์ `.gitignore` แล้ววางเนื้อหานี้

```gitignore
# ไฟล์ที่ workflow สร้างตอนทดสอบในเครื่อง
out/
*.tar.gz
*.sha256

# state ของ Supabase CLI
supabase/.temp/
```

### 2.3 `README.md` (วิธี restore)

- [ ] แทนที่ `README.md` ที่ GitHub สร้างให้ ด้วยเนื้อหานี้

````md
# Watt Cafe backups

repo นี้เก็บเฉพาะ workflow backup และวิธี restore ไม่มีโค้ดแอป

## ดาวน์โหลดและตรวจสอบ

```bash
aws s3 cp "s3://<BUCKET>/wattcafe/YYYY/MM/backup-....tar.gz" . \
  --endpoint-url "https://<ACCOUNT_ID>.r2.cloudflarestorage.com"
sha256sum -c backup-....tar.gz.sha256
tar -xzf backup-....tar.gz
```

## Restore เข้าโปรเจกต์ใหม่ (ห้ามทับ production)

```bash
psql "$TARGET_DB_URL" -v ON_ERROR_STOP=1 -f schema.sql
psql "$TARGET_DB_URL" -v ON_ERROR_STOP=1 -f data.sql
```

## ข้อควรรู้

- `schema.sql` ใช้ `CREATE TABLE IF NOT EXISTS` จึงรันซ้ำได้ระดับหนึ่ง
- `data.sql` รันซ้ำไม่ได้ (duplicate key) ใช้กับฐานข้อมูลว่างเท่านั้น
- dump ไม่รวมข้อมูลใน `auth` (Google identities) หลัง restore ต้องให้ Staff ล็อกอิน Google ใหม่
- ถ้า `public.users` มี FK ไป `auth.users(id)` การ restore `data.sql` จะพังเพราะ auth ว่าง
- ควรทดสอบ restore ลงโปรเจกต์ชั่วคราวทุก 3 เดือน
````

- [ ] ตรวจว่า markdown ของ README ไม่มี code fence ซ้อนกันจนพัง (เปิดดู preview บน GitHub)

### 2.4 commit และ push

- [ ] รัน

```powershell
git add .github/workflows/backup.yml .gitignore README.md
git commit -m "chore: เพิ่ม workflow backup รายวันไปยัง R2"
git push origin main
```

- [ ] เปิด repo บน GitHub แล้วเห็นทั้ง 3 ไฟล์

---

## 3. สร้าง R2 bucket

- [ ] เปิด Cloudflare Dashboard → **R2 Object Storage**
- [ ] กด **Create bucket**
- [ ] **Bucket name** ใส่ `wattcafe-backups`
- [ ] เลือก location ที่ใกล้ที่สุด (เช่น Asia-Pacific)
- [ ] กด **Create bucket**
- [ ] ตรวจว่า bucket เป็น **private** (ค่าเริ่มต้น) และไม่มี public access
- [ ] ไปที่ bucket → **Settings** → **Object lifecycle rules**
- [ ] เพิ่ม rule: **Delete objects** เมื่ออายุครบ **400 วัน**
- [ ] บันทึกค่า `R2_ENDPOINT` ไว้ที่หน้า Overview ของ R2

---

## 4. สร้าง R2 API token

- [ ] ไปที่ R2 → **Manage R2 API Tokens** → **Create API token**
- [ ] ตั้งชื่อ เช่น `wattcafe-backup`
- [ ] **Permissions** เลือก **Object Read & Write**
- [ ] **Specify bucket** เลือกเฉพาะ `wattcafe-backups` (อย่าให้ทุก bucket)
- [ ] ตั้ง TTL ตามต้องการ (แนะนำ 1 ปี แล้วหมุนก่อนหมด)
- [ ] กด **Create**
- [ ] คัดลอก **Access Key ID** และ **Secret Access Key** เก็บใน password manager ทันที (แสดงครั้งเดียว)
- [ ] ตรวจว่าค่าที่คัดลอกขึ้นต้นถูกต้องและไม่มีช่องว่างติดมา

---

## 5. ใส่ secrets และ variables ใน GitHub

> ใช้ **repository secrets** ไม่ใช่ environment secrets เพราะ repo เป็น private และใช้ GitHub Free
> secret ไม่ข้าม repo — ต้องใส่ใน `wattcafe-ops` เท่านั้น

- [ ] เปิด `wattcafe-ops` → **Settings** → **Secrets and variables** → **Actions**
- [ ] แท็บ **Secrets** → **New repository secret** แล้วเพิ่มทีละตัว

| Secret                  | ค่า                      |
| ----------------------- | ------------------------ |
| `SUPABASE_ACCESS_TOKEN` | token จากข้อ 5.1         |
| `SUPABASE_DB_PASSWORD`  | รหัสฐานข้อมูลของโปรเจกต์ |
| `R2_ACCESS_KEY_ID`      | จากข้อ 4                 |
| `R2_SECRET_ACCESS_KEY`  | จากข้อ 4                 |

- [ ] แท็บ **Variables** → **New repository variable** แล้วเพิ่มทีละตัว

| Variable               | ค่า                                             |
| ---------------------- | ----------------------------------------------- |
| `SUPABASE_PROJECT_REF` | `<PROJECT_REF>`                                 |
| `R2_ENDPOINT`          | `https://<ACCOUNT_ID>.r2.cloudflarestorage.com` |
| `R2_BUCKET`            | `wattcafe-backups`                              |

- [ ] ตรวจว่าชื่อ secret ตรงเป๊ะทั้งตัวพิมพ์เล็กใหญ่
- [ ] ตรวจว่าไม่มี secret ถูกใส่ในแท็บ Variables

### 5.1 สร้าง `SUPABASE_ACCESS_TOKEN` (ถ้ายังไม่มี)

- [ ] เปิด https://supabase.com/dashboard/account/tokens
- [ ] **Generate new token**
- [ ] Name: `wattcafe-backup`
- [ ] Expires in: **1 year** (หรือ custom ไม่เกิน 1 ปี)
- [ ] Resource access: **Specific project** → org ของคุณ → `wattcafe-pos`
- [ ] Permissions: เริ่มจาก **No access** แล้วเปิด Read เฉพาะ
  - [ ] Project Settings
  - [ ] API Keys
  - [ ] API Key Secrets
  - [ ] Database
- [ ] ตรวจหน้า review ว่าไม่มีสิทธิ์ write และ scope อยู่ที่โปรเจกต์เดียว
- [ ] กด **Create** แล้วคัดลอกค่า `sbp_fc...` ทันที
- [ ] ใส่ค่าเป็น secret `SUPABASE_ACCESS_TOKEN` ในข้อ 5
- [ ] กลับไปที่หน้า tokens แล้ว **Revoke** token เก่าที่ scope org เดิม (ถ้ามี)

> token นี้เป็น read-only จึงใช้กับ backup ได้ แต่ใช้ `supabase db push` ไม่ได้
> ตอนทำ deploy ที่ต้อง push migration ต้องสร้าง token อีกตัวที่มีสิทธิ์ Migrations/Database read-write

---

## 6. ทดสอบรันครั้งแรก

- [ ] เปิด `wattcafe-ops` → **Actions**
- [ ] เลือก workflow **Database backup**
- [ ] กด **Run workflow** → เลือก branch `main` → **Run workflow**
- [ ] เปิด log ของ run ล่าสุด
- [ ] ตรวจว่า step **Verify dump** ผ่านและมีบรรทัด `uploaded s3://...`
- [ ] เปิด R2 → bucket `wattcafe-backups` → เห็น object ใต้ `wattcafe/YYYY/MM/`
- [ ] ดาวน์โหลดไฟล์ `.sha256` และ `.tar.gz` มาลองตรวจในเครื่อง

```powershell
sha256sum -c backup-....tar.gz.sha256
tar -tzf backup-....tar.gz
```

- [ ] ตรวจว่าใน archive มี `schema.sql` และ `data.sql`
- [ ] (แนะนำ) ทดสอบ restore ลงโปรเจกต์ Supabase ชั่วคราวหรือ Supabase local ตาม README

---

## 7. ตั้งเวลาและตรวจสอบระยะยาว

- [ ] ตรวจว่า cron คือ `0 18 * * *` (01:00 Asia/Bangkok)
- [ ] จำว่า GitHub cron เป็นเวลา UTC และอาจล่าช้าได้ 15–30 นาที
- [ ] เปิดการแจ้งเตือนเมื่อ workflow ล้มเหลว (GitHub ส่งอีเมลถึงเจ้าของ repo ตามค่าเริ่มต้น)
- [ ] ตั้งเตือนในปฏิทิน: ตรวจ backup เดือนละครั้ง
- [ ] ตั้งเตือนในปฏิทิน: ทดสอบ restore ทุก 3 เดือน
- [ ] ตั้งเตือนในปฏิทิน: หมุน token ก่อนหมดอายุ 2 สัปดาห์

---

## 8. ความปลอดภัย

- [ ] เปิด 2FA ของบัญชี GitHub
- [ ] เปิด 2FA ของบัญชี Supabase และ Cloudflare
- [ ] ตรวจว่า repo `wattcafe-ops` เป็น private
- [ ] ไปที่ **Settings → Actions → General → Workflow permissions** เลือก **Read repository contents**
- [ ] ไม่เพิ่ม collaborator เว้นแต่จำเป็น
- [ ] ห้ามอัปโหลด dump เป็น artifact หรือ release ใน repo ใด ๆ
- [ ] เก็บ token และ R2 key ใน password manager
- [ ] หมุน token ก่อนหมดอายุทุกปี
- [ ] ตรวจว่า `.env` ไม่ถูก commit ใน repo นี้ (repo นี้ไม่ต้องใช้ `.env` เลย)

---

## 9. แก้ปัญหาที่พบบ่อย

| อาการ                                                | สาเหตุ                          | วิธีแก้                                                                            |
| ---------------------------------------------------- | ------------------------------- | ---------------------------------------------------------------------------------- |
| `ProjectRefNotLinkedError`                           | `supabase link` ไม่สำเร็จ       | ตรวจ `SUPABASE_ACCESS_TOKEN` และ `SUPABASE_PROJECT_REF`                            |
| `401`                                                | token ผิดหรือหมดอายุ            | สร้าง token ใหม่แล้วอัปเดต secret                                                  |
| `403` + `missing_permissions`                        | token ขาดสิทธิ์                 | สร้าง token ใหม่พร้อม Project Settings, API Keys, API Key Secrets, Database (Read) |
| `permission denied to alter role cli_login_postgres` | ไม่มี `SUPABASE_DB_PASSWORD`    | ใส่ secret `SUPABASE_DB_PASSWORD`                                                  |
| `AccessDenied` จาก R2                                | key ผิดหรือ scope ไม่ตรง bucket | ตรวจ `R2_ACCESS_KEY_ID`, `R2_SECRET_ACCESS_KEY`, `R2_ENDPOINT`, `R2_BUCKET`        |
| `No such bucket`                                     | ชื่อ bucket หรือ endpoint ผิด   | เทียบค่ากับหน้า R2 อีกครั้ง                                                        |
| `sha256sum` ไม่ตรง                                   | ไฟล์เสียหายตอนดาวน์โหลด         | ดาวน์โหลดใหม่                                                                      |
| `duplicate key` ตอน restore                          | รัน `data.sql` ซ้ำ              | ใช้ฐานข้อมูลว่างเท่านั้น                                                           |
| dump มีแต่ schema ไม่มีข้อมูล                        | `--data-only` ไม่ได้รัน         | ตรวจ step **Dump schema and data** ใน log                                          |

---

## 10. ตรวจว่าครบ

- [ ] repo `wattcafe-ops` เป็น private
- [ ] มี `.github/workflows/backup.yml`
- [ ] มี secret ครบ 4 ตัว
- [ ] มี variable ครบ 3 ตัว
- [ ] R2 bucket เป็น private และมี lifecycle 400 วัน
- [ ] R2 token จำกัดเฉพาะ bucket
- [ ] รัน workflow แบบ manual ผ่าน และมี object ใน R2
- [ ] ดาวน์โหลด backup แล้วตรวจ sha256 ผ่าน
- [ ] ไม่มี dump หรือ secret ถูก commit ใน repo
- [ ] ตั้งเตือนหมุน token และทดสอบ restore แล้ว
