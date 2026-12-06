# ตั้งค่า private repo `wattcafe-ops` สำหรับ backup ฐานข้อมูล

เอกสารนี้พาสร้าง repo ส่วนตัวสำหรับรัน backup รายวันแยกจาก repo แอป โดยไม่ให้ไฟล์ dump หรือ credential ปนกับ repo ที่ใช้โชว์ใน portfolio

- ใช้เวลา 30–45 นาที
- ค่าใช้จ่าย 0 บาท (R2 free 10 GB + GitHub Free 2,000 Actions minutes/เดือน สำหรับ private repo)
- ทำครั้งเดียว แล้ว workflow จะรันเองทุกวัน

> **Supabase Free ไม่มี backup อัตโนมัติ** — ถ้าไม่ตั้ง workflow นี้ ฐานข้อมูลจะไม่มีจุดกู้คืนเลย
> workflow นี้จึงเป็น backup ชุดหลักเพียงชุดเดียว ต้องพิสูจน์ว่า restore ได้จริงตามข้อ 6.3
>
> การล้างข้อมูลรายวัน (ข้อความดิบ 45 วัน, ออเดอร์ 1 ปี) เป็นคนละเรื่องกับ backup
> รอบล้างทำงานใน webhook แรกของวันตาม ADR-0007 และดูจำนวนก่อนลบได้ด้วย `npm run purge:dry-run`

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

### backup ครอบคลุมอะไร

| เก็บไว้ใน dump                                      | ไม่เก็บ และกู้คืนอย่างไร                                                                                                                |
| --------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------- |
| ตาราง, ฟังก์ชัน, trigger, policy ใน schema `public` | schema ที่ Supabase จัดการเอง (`auth`, `storage`, `realtime`, `supabase_migrations` ฯลฯ) — ระบบสร้างใหม่ให้เอง                          |
| ข้อมูลทุกแถวในตาราง `public`                        | ผู้ใช้ใน `auth.users` — สร้างบัญชีใหม่แล้วให้ล็อกอิน Google อีกครั้ง จากนั้นผูกอีเมลกับ `public.users` (SQL อยู่ใน README ของ ops repo) |
|                                                     | ไฟล์ใน Supabase Storage — ระบบนี้ไม่มีการอัปโหลดไฟล์                                                                                    |
|                                                     | Edge Function — ระบบนี้ใช้ Cloudflare Workers ซึ่งมีโค้ดอยู่ใน git                                                                      |
|                                                     | custom role — ระบบนี้ใช้ role มาตรฐานของ Supabase เท่านั้น                                                                              |

> dump ถูกเข้ารหัสด้วย age ก่อนออกจาก runner ทุกครั้ง ไฟล์ที่อยู่ใน R2 จึงอ่านไม่ได้ถ้าไม่มี private key

### ค่าที่ต้องเตรียม

| ค่า                    | ได้จาก                                                                                        |
| ---------------------- | --------------------------------------------------------------------------------------------- |
| `PROJECT_REF`          | URL ของโปรเจกต์ Supabase `dashboard/project/<ref>`                                            |
| `DB_PASSWORD`          | รหัสฐานข้อมูลที่ตั้งตอนสร้างโปรเจกต์ (ถ้าลืมให้ reset ใน Dashboard)                           |
| `R2_ACCOUNT_ID`        | Cloudflare Dashboard → R2 → Overview                                                          |
| `R2_BUCKET`            | ชื่อ bucket ที่จะสร้าง เช่น `wattcafe-backups`                                                |
| `R2_ENDPOINT`          | ประกอบจาก **Account ID** (R2 → Overview) เป็น `https://<ACCOUNT_ID>.r2.cloudflarestorage.com` |
| `R2_ACCESS_KEY_ID`     | R2 API token ที่สร้างในข้อ 4                                                                  |
| `R2_SECRET_ACCESS_KEY` | R2 API token ที่สร้างในข้อ 4                                                                  |
| `BACKUP_AGE_RECIPIENT` | public key จาก `age-keygen` (ข้อ 5.2)                                                         |

---

## 1. สร้าง repo private

- [x] เปิด https://github.com/new
- [x] **Owner** เลือกบัญชีของคุณ
- [x] **Repository name** ใส่ `wattcafe-ops`
- [x] **Visibility** เลือก **Private**
- [x] ติ๊ก **Add a README file**
- [x] กด **Create repository**
- [x] เปิดหน้า repo แล้วตรวจว่ามีป้าย **Private** มุมซ้ายบน

### clone ลงเครื่อง

- [x] เปิด PowerShell แล้วรัน

```powershell
cd C:\CodingPracticing
git clone https://github.com/<GITHUB_USER>/wattcafe-ops.git
cd wattcafe-ops
git status
```

- [x] ตรวจว่า `git status` ทำงานและ branch คือ `main`

---

## 2. สร้างไฟล์ใน repo

### 2.1 `.github/workflows/backup.yml`

- [x] สร้างโฟลเดอร์ `.github\workflows`
- [x] สร้างไฟล์ `.github\workflows\backup.yml` แล้ววางเนื้อหานี้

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

# ไม่มี secret ที่ระดับ workflow/job — ใส่เฉพาะ step ที่ใช้จริง
env:
  # AWS CLI v2 ใส่ checksum อัตโนมัติซึ่ง R2 ยังไม่รองรับ
  AWS_REQUEST_CHECKSUM_CALCULATION: when_required
  AWS_RESPONSE_CHECKSUM_VALIDATION: when_required
  AWS_DEFAULT_REGION: auto

jobs:
  backup:
    runs-on: ubuntu-latest
    timeout-minutes: 20

    # workflow นี้ไม่ checkout repo เพราะไม่ได้อ่านไฟล์ใดจาก repo
    # (สร้าง supabase/config.toml ชั่วคราวด้วย supabase init)
    steps:
      - name: Install Supabase CLI 2.122.0
        run: |
          set -euo pipefail
          version="2.122.0"
          base="https://github.com/supabase/cli/releases/download/v${version}"
          name="supabase_${version}_linux_amd64.tar.gz"
          cd /tmp
          curl -fsSL -O "$base/$name"
          curl -fsSL -o checksums.txt "$base/checksums.txt"
          grep " ${name}\$" checksums.txt | sha256sum -c -
          tar -xzf "$name" supabase
          sudo install -m 0755 supabase /usr/local/bin/supabase
          supabase --version

      - name: Install age
        run: |
          set -euo pipefail
          sudo apt-get update -qq
          sudo apt-get install -y -qq age
          age --version

      - name: Link project
        env:
          SUPABASE_ACCESS_TOKEN: ${{ secrets.SUPABASE_ACCESS_TOKEN }}
          SUPABASE_DB_PASSWORD: ${{ secrets.SUPABASE_DB_PASSWORD }}
          SUPABASE_PROJECT_REF: ${{ vars.SUPABASE_PROJECT_REF }}
        run: |
          set -euo pipefail
          # CLI 2.122.0 ไม่ถามโต้ตอบถ้าไม่ใส่ --interactive
          test -f supabase/config.toml || supabase init
          supabase link \
            --project-ref "$SUPABASE_PROJECT_REF" \
            --password "$SUPABASE_DB_PASSWORD"

      - name: Dump schema and data
        env:
          SUPABASE_ACCESS_TOKEN: ${{ secrets.SUPABASE_ACCESS_TOKEN }}
          SUPABASE_DB_PASSWORD: ${{ secrets.SUPABASE_DB_PASSWORD }}
        run: |
          set -euo pipefail
          mkdir -p out
          # ค่าเริ่มต้นของ CLI ตัด schema ที่ Supabase จัดการเองออกให้แล้ว
          supabase db dump --linked --password "$SUPABASE_DB_PASSWORD" \
            -f out/schema.sql
          supabase db dump --linked --password "$SUPABASE_DB_PASSWORD" \
            --data-only -f out/data.sql

      - name: Verify dump
        run: |
          set -euo pipefail
          test -s out/schema.sql
          test -s out/data.sql
          if ! grep -q 'CREATE TABLE' out/schema.sql; then
            echo "::error::schema.sql ไม่มี CREATE TABLE — dump ไม่สมบูรณ์"
            exit 1
          fi
          # เช็กแบบหลวม: ถ้าฟังก์ชันถูกเปลี่ยนชื่อในอนาคต ให้เตือนแทนการทำให้ backup ล้ม
          grep -q 'record_incoming_message' out/schema.sql \
            || echo "::warning::ไม่พบ record_incoming_message ใน schema.sql (อาจถูกเปลี่ยนชื่อ)"
          if ! grep -q '^INSERT INTO "public"\.' out/data.sql; then
            echo "::warning::data.sql ไม่มี INSERT ใน public (ฐานข้อมูลอาจว่าง)"
          fi
          wc -c out/schema.sql out/data.sql

      - name: Archive and encrypt
        env:
          BACKUP_AGE_RECIPIENT: ${{ vars.BACKUP_AGE_RECIPIENT }}
        run: |
          set -euo pipefail
          stamp="$(date -u +%Y-%m-%dT%H%M%SZ)"
          echo "STAMP=$stamp" >> "$GITHUB_ENV"
          tar -czf "/tmp/backup-$stamp.tar.gz" -C out schema.sql data.sql
          age --encrypt --recipient "$BACKUP_AGE_RECIPIENT" \
            --output "backup-$stamp.tar.gz.age" "/tmp/backup-$stamp.tar.gz"
          rm -f "/tmp/backup-$stamp.tar.gz"
          sha256sum "backup-$stamp.tar.gz.age" > "backup-$stamp.tar.gz.age.sha256"
          cat "backup-$stamp.tar.gz.age.sha256"

      - name: Upload to R2
        env:
          R2_ENDPOINT: ${{ vars.R2_ENDPOINT }}
          R2_BUCKET: ${{ vars.R2_BUCKET }}
          AWS_ACCESS_KEY_ID: ${{ secrets.R2_ACCESS_KEY_ID }}
          AWS_SECRET_ACCESS_KEY: ${{ secrets.R2_SECRET_ACCESS_KEY }}
        run: |
          set -euo pipefail
          # ตัดปี/เดือนจาก STAMP ตัวเดียวกับชื่อไฟล์ กันกรณีรันข้ามเดือน
          key="wattcafe/${STAMP:0:4}/${STAMP:5:2}/backup-$STAMP.tar.gz.age"
          aws s3 cp "backup-$STAMP.tar.gz.age" "s3://$R2_BUCKET/$key" \
            --endpoint-url "$R2_ENDPOINT" --only-show-errors
          aws s3 cp "backup-$STAMP.tar.gz.age.sha256" "s3://$R2_BUCKET/$key.sha256" \
            --endpoint-url "$R2_ENDPOINT" --only-show-errors
          remote="$(aws s3api head-object --bucket "$R2_BUCKET" --key "$key" \
            --endpoint-url "$R2_ENDPOINT" --query ContentLength --output text)"
          local_size="$(stat -c%s "backup-$STAMP.tar.gz.age")"
          if [ "$remote" != "$local_size" ]; then
            echo "::error::ขนาดบน R2 ($remote) ไม่ตรงกับต้นฉบับ ($local_size)"
            exit 1
          fi
          echo "uploaded s3://$R2_BUCKET/$key ($local_size bytes)"

      - name: แจ้งเตือนเมื่อล้มเหลว (ไม่บังคับ)
        if: failure()
        env:
          NOTIFY_WEBHOOK_URL: ${{ secrets.NOTIFY_WEBHOOK_URL }}
          RUN_URL: ${{ github.server_url }}/${{ github.repository }}/actions/runs/${{ github.run_id }}
        run: |
          if [ -z "$NOTIFY_WEBHOOK_URL" ]; then
            echo "ไม่ได้ตั้ง NOTIFY_WEBHOOK_URL — ข้าม (GitHub ยังส่งอีเมลเมื่อ scheduled workflow ล้มเหลว)"
            exit 0
          fi
          payload="{\"content\":\"backup ล้มเหลว: $RUN_URL\",\"text\":\"backup ล้มเหลว: $RUN_URL\"}"
          curl -fsS -X POST -H "Content-Type: application/json" -d "$payload" "$NOTIFY_WEBHOOK_URL"
```

### 2.2 `.gitignore`

- [x] สร้างไฟล์ `.gitignore` แล้ววางเนื้อหานี้

```gitignore
# ไฟล์ที่ workflow สร้างตอนทดสอบในเครื่อง
out/
*.tar.gz
*.age
*.sha256

# private key ของ age — ห้าม commit
age-key*.txt

# state ของ Supabase CLI
supabase/.temp/
```

- [x] ตรวจว่า `age-key*.txt` และ `*.age` อยู่ใน `.gitignore`

### 2.3 `README.md` (วิธี restore)

- [x] แทนที่ `README.md` ที่ GitHub สร้างให้ ด้วยเนื้อหานี้

````md
# Watt Cafe backups

repo นี้เก็บเฉพาะ workflow backup และวิธี restore ไม่มีโค้ดแอป

## ไฟล์ที่ได้จาก workflow

- `backup-<UTC>.tar.gz.age` — `schema.sql` + `data.sql` เข้ารหัสด้วย age
- `backup-<UTC>.tar.gz.age.sha256` — checksum ของไฟล์เข้ารหัส

## ดาวน์โหลดและตรวจสอบ

```bash
export R2_ENDPOINT="https://<ACCOUNT_ID>.r2.cloudflarestorage.com"
aws s3 cp "s3://wattcafe-backups/wattcafe/YYYY/MM/backup-....tar.gz.age" . \
  --endpoint-url "$R2_ENDPOINT"
aws s3 cp "s3://wattcafe-backups/wattcafe/YYYY/MM/backup-....tar.gz.age.sha256" . \
  --endpoint-url "$R2_ENDPOINT"
sha256sum -c backup-....tar.gz.age.sha256
```

## ถอดรหัส

ต้องมี `age-key.txt` ที่สร้างคู่กับ public key ที่ใช้ตอน backup (เก็บนอก GitHub)

```bash
age --decrypt --identity age-key.txt \
  --output backup-....tar.gz backup-....tar.gz.age
tar -xzf backup-....tar.gz
```

## Restore เข้าโปรเจกต์ใหม่

> ห้าม restore ทับ production ให้สร้างโปรเจกต์ Supabase ชั่วคราวแล้วลบทิ้งหลังทดสอบ

1. สร้างโปรเจกต์ใหม่ แล้ว push schema จาก repo แอป (ทางที่แนะนำ เพราะ RLS/policy/grant มาจาก migration)

```bash
git clone https://github.com/jatnipit/wattcafe-pos.git
cd wattcafe-pos
supabase link --project-ref <TEMP_REF>
supabase db push        # ต้องใช้ token ที่มีสิทธิ์ Database/Migrations แบบ read-write
```

2. นำเข้าข้อมูล

```bash
psql "$TARGET_DB_URL" -v ON_ERROR_STOP=1 -f data.sql
```

> ถ้าเครื่องไม่มี `psql` ใช้ Docker ได้:
> `docker run --rm -v "$PWD:/work" -w /work postgres:17-alpine psql "$TARGET_DB_URL" -v ON_ERROR_STOP=1 -f data.sql`

3. สร้างบัญชีผู้ใช้ใหม่ใน Supabase Auth (Google sign-in) แล้วผูกกับ `public.users` ด้วยอีเมล (ถ้าระบบยังไม่มีตาราง `public.users` ให้ข้ามข้อนี้)

```sql
-- รันหลังผู้ใช้ล็อกอิน Google ครั้งแรก (หรือหลังสร้างบัญชีใน Dashboard)
update public.users u
set supabase_user_id = a.id
from auth.users a
where lower(a.email) = lower(u.email)
  and u.supabase_user_id is distinct from a.id;
```

4. ตรวจจำนวนแถวเทียบกับตอน backup

```sql
select 'messages' as table_name, count(*) from public.messages;
-- เพิ่มตารางอื่นตามที่มีในระบบ เช่น public.orders
```

## ทางสำรอง: restore จาก schema.sql

ใช้เมื่อ migration ใน repo แอปหาย หรือ schema ถูกแก้ด้วยมือ

```bash
psql "$TARGET_DB_URL" -v ON_ERROR_STOP=1 -f schema.sql
psql "$TARGET_DB_URL" -v ON_ERROR_STOP=1 -f data.sql
```

## ข้อควรรู้

- dump ไม่รวม schema ที่ Supabase จัดการเอง (`auth`, `storage`, `realtime`, `supabase_migrations` ฯลฯ) เพราะกู้คืนทับของที่ระบบสร้างไว้จะพัง
- dump ไม่รวมผู้ใช้ใน `auth.users` — หลัง restore ต้องสร้างบัญชีใหม่แล้วรัน SQL ผูกอีเมลด้านบน
- ไม่ได้ dump `--role-only` เพราะระบบนี้ใช้ role มาตรฐานของ Supabase (`anon`, `authenticated`, `service_role`) เท่านั้น
- ระบบนี้ไม่มีไฟล์ใน Storage และไม่มี Edge Function (deploy ผ่าน Cloudflare Workers ซึ่งมีโค้ดใน git)
- `data.sql` รันซ้ำไม่ได้ (duplicate key) ใช้กับฐานข้อมูลว่างหลัง push migration เท่านั้น
- ถ้า `data.sql` ชนกับแถวใน `supabase_migrations.schema_migrations` ให้ลบแถวในตารางนั้นก่อนนำเข้า
- ห้ามให้ `public.users` มี FK ไป `auth.users(id)` — auth ไม่ได้ถูก dump ดังนั้น `data.sql` จะ import ไม่ผ่าน ใช้คอลัมน์ `supabase_user_id` เป็น uuid เปล่าแล้วผูกด้วย SQL ด้านบน
- ต้องทดสอบ restore ลงโปรเจกต์ชั่วคราวทุก 3 เดือน
- ถ้า private key หาย backup จะอ่านไม่ได้อีก — เก็บสำรองไว้ 2 ที่ที่แยกจากกัน
- Supabase Free ไม่มี backup อัตโนมัติ repo นี้จึงเป็นจุดกู้คืนชุดเดียว และไฟล์จะหายตาม R2 lifecycle เมื่อครบ 90 วัน
````

- [x] ตรวจว่า markdown ของ README ไม่มี code fence ซ้อนกันจนพัง (เปิดดู preview บน GitHub)

### 2.4 commit และ push

- [ ] รัน

```powershell
git add .github/workflows/backup.yml .gitignore README.md
git commit -m "chore: เพิ่ม workflow backup รายวันไปยัง R2"
git push origin main
```

- [x] เปิด repo บน GitHub แล้วเห็นทั้ง 3 ไฟล์

---

## 3. สร้าง R2 bucket

- [x] เปิด Cloudflare Dashboard → **R2 Object Storage**
- [x] กด **Create bucket**
- [x] **Bucket name** ใส่ `wattcafe-backups`
- [x] เลือก location ที่ใกล้ที่สุด (เช่น Asia-Pacific)
- [x] กด **Create bucket**
- [x] ตรวจว่า bucket เป็น **private** (ค่าเริ่มต้น) และไม่มี public access
- [x] ไปที่ bucket → **Settings** → **Object lifecycle rules**
- [x] เพิ่ม rule: **Delete objects** เมื่ออายุครบ **90 วัน**
- [x] เปิด R2 → **Overview** แล้วคัดลอก **Account ID** (ค่าหลายหลัก อยู่ในการ์ดรายละเอียดบัญชี)
      ถ้าหาไม่เจอ ให้ดูจาก URL ของ dashboard: `https://dash.cloudflare.com/<ACCOUNT_ID>/r2/overview`
- [x] ประกอบค่า `R2_ENDPOINT` เอง = `https://<ACCOUNT_ID>.r2.cloudflarestorage.com`
      ห้ามมี `/` ปิดท้าย, ห้ามต่อชื่อ bucket, และห้ามใช้ URL แบบ `r2.dev`
- [x] จดค่า `R2_ENDPOINT` ไว้ไปใส่ variable ในข้อ 5

> R2 ไม่ได้ให้ endpoint แยกตาม bucket มาเป็นค่าสำเร็จรูป — endpoint ของ S3 API คือ `<ACCOUNT_ID>.r2.cloudflarestorage.com`
> ค่าเดียวกันนี้ใช้ได้กับทุก bucket ในบัญชี จึงต้องระบุชื่อ bucket แยกใน `R2_BUCKET` และใน key ของ object

> 90 วัน = จุดกู้คืนรายวัน 90 จุด ซึ่งพอสำหรับจับข้อมูลเสียที่เพิ่งเกิด และไม่เก็บข้อความลูกค้านานเกินความจำเป็น (ระบบลบข้อความจริงที่ 45 วัน)
> ถ้าอยากเก็บนานขึ้นปรับได้ที่ lifecycle rule เดียว ไม่ต้องแก้ workflow

---

## 4. สร้าง R2 API token

- [x] ไปที่ R2 → **Manage R2 API Tokens** → **Create API token**
- [x] ตั้งชื่อ เช่น `wattcafe-backup`
- [x] **Permissions** เลือก **Object Read & Write**
- [x] **Specify bucket** เลือกเฉพาะ `wattcafe-backups` (อย่าให้ทุก bucket)
- [x] ตั้ง TTL ตามต้องการ (แนะนำ 1 ปี แล้วหมุนก่อนหมด)
- [x] กด **Create**
- [x] คัดลอก **Access Key ID** และ **Secret Access Key** เก็บใน password manager ทันที (แสดงครั้งเดียว)
- [x] ตรวจว่าค่าที่คัดลอกขึ้นต้นถูกต้องและไม่มีช่องว่างติดมา

---

## 5. ใส่ secrets และ variables ใน GitHub

> ใช้ **repository secrets** ไม่ใช่ environment secrets เพราะ repo เป็น private และใช้ GitHub Free
> secret ไม่ข้าม repo — ต้องใส่ใน `wattcafe-ops` เท่านั้น

- [x] เปิด `wattcafe-ops` → **Settings** → **Secrets and variables** → **Actions**
- [x] แท็บ **Secrets** → **New repository secret** แล้วเพิ่มทีละตัว

| Secret                  | ค่า                                                              |
| ----------------------- | ---------------------------------------------------------------- |
| `SUPABASE_ACCESS_TOKEN` | token จากข้อ 5.1                                                 |
| `SUPABASE_DB_PASSWORD`  | รหัสฐานข้อมูลของโปรเจกต์                                         |
| `R2_ACCESS_KEY_ID`      | จากข้อ 4                                                         |
| `R2_SECRET_ACCESS_KEY`  | จากข้อ 4                                                         |
| `NOTIFY_WEBHOOK_URL`    | ไม่บังคับ — webhook Discord/Slack สำหรับแจ้งเมื่อ backup ล้มเหลว |

- [x] แท็บ **Variables** → **New repository variable** แล้วเพิ่มทีละตัว

| Variable               | ค่า                                             |
| ---------------------- | ----------------------------------------------- |
| `SUPABASE_PROJECT_REF` | `<PROJECT_REF>`                                 |
| `R2_ENDPOINT`          | `https://<ACCOUNT_ID>.r2.cloudflarestorage.com` |
| `R2_BUCKET`            | `wattcafe-backups`                              |
| `BACKUP_AGE_RECIPIENT` | public key `age1...` จากข้อ 5.2                 |

- [ ] ตรวจว่าชื่อ secret ตรงเป๊ะทั้งตัวพิมพ์เล็กใหญ่
- [ ] ตรวจว่าไม่มี secret ถูกใส่ในแท็บ Variables

### 5.1 สร้าง `SUPABASE_ACCESS_TOKEN` (ถ้ายังไม่มี)

- [x] เปิด https://supabase.com/dashboard/account/tokens
- [x] **Generate new token**
- [x] Name: `wattcafe-backup`
- [x] Expires in: **1 year** (หรือ custom ไม่เกิน 1 ปี)
- [x] Resource access: **Specific project** → org ของคุณ → `wattcafe-pos`
- [x] Permissions: เริ่มจาก **No access** แล้วเปิด Read เฉพาะ
  - [x] Project Settings
  - [x] API Keys
  - [x] API Key Secrets
  - [x] Database
- [x] ตรวจหน้า review ว่าไม่มีสิทธิ์ write และ scope อยู่ที่โปรเจกต์เดียว
- [x] กด **Create** แล้วคัดลอกค่า `sbp_fc...` ทันที
- [x] ใส่ค่าเป็น secret `SUPABASE_ACCESS_TOKEN` ในข้อ 5
- [x] กลับไปที่หน้า tokens แล้ว **Revoke** token เก่าที่ scope org เดิม (ถ้ามี)

> token นี้เป็น read-only จึงใช้กับ backup ได้ แต่ใช้ `supabase db push` ไม่ได้
> ตอนทำ deploy ที่ต้อง push migration ต้องสร้าง token อีกตัวที่มีสิทธิ์ Migrations/Database read-write

### 5.2 สร้าง age key สำหรับเข้ารหัส backup

ทำครั้งเดียว ใช้คู่กันตลอด: **public key** อยู่ใน GitHub, **private key** อยู่กับคุณเท่านั้น

- [x] ติดตั้ง age บนเครื่อง: `winget install --id FiloSottile.age` แล้วเปิด PowerShell ใหม่
- [x] ตรวจว่าใช้ได้: `age --version` และ `age-keygen --version`
- [x] สร้างคู่ key: `age-keygen -o "$env:USERPROFILE\age-key.txt"`
- [x] คัดลอกบรรทัด `Public key: age1...` ไปใส่ variable `BACKUP_AGE_RECIPIENT` ในข้อ 5
- [x] เก็บ `age-key.txt` ใน password manager และสำเนาอีกที่ที่แยกจากกัน (USB ที่ไม่ได้ต่อเน็ต หรือพิมพ์ใส่ซอง)
- [x] ตรวจว่าไม่มีไฟล์นี้หลุดเข้า repo: `git status --short` ต้องไม่เห็น `age-key.txt`
- [ ] ทดสอบถอดรหัสด้วยไฟล์นี้ในข้อ 6 (ถ้าถอดไม่ได้ แปลว่า key ไม่ตรงกับที่ใช้ตอน backup)

> ถ้า private key หาย backup ทุกไฟล์จะอ่านไม่ได้ และระบบไม่มีการกู้ key ให้
> ถ้าต้องหมุน key: สร้างคู่ใหม่ เปลี่ยน variable แล้วรัน backup หนึ่งครั้ง — backup เก่ายังต้องใช้ key เก่าถอดจนหมดอายุตาม lifecycle

---

## 6. ทดสอบรันครั้งแรก

### 6.1 รัน workflow

- [ ] เปิด `wattcafe-ops` → **Actions**
- [ ] เลือก workflow **Database backup**
- [ ] กด **Run workflow** → เลือก branch `main` → **Run workflow**
- [ ] เปิด log ของ run ล่าสุด
- [ ] ตรวจว่า step **Verify dump** ผ่านและมีบรรทัด `uploaded s3://...` พร้อมขนาดไฟล์
- [ ] เปิด R2 → bucket `wattcafe-backups` → เห็น object ใต้ `wattcafe/YYYY/MM/` และลงท้าย `.tar.gz.age`

### 6.2 ดาวน์โหลด ตรวจ checksum และถอดรหัส

- [ ] ดาวน์โหลดทั้ง `.tar.gz.age` และ `.sha256` ลงโฟลเดอร์เดียวกัน
      (ถ้าไม่ติดตั้ง AWS CLI ในเครื่อง ใช้ Cloudflare Dashboard → R2 → bucket → เลือก object → **Download** แทนได้)
- [ ] ตรวจ checksum ใน PowerShell

```powershell
$file = "backup-....tar.gz.age"
$expected = (Get-Content "$file.sha256").Split(" ")[0]
$actual = (Get-FileHash $file -Algorithm SHA256).Hash.ToLower()
if ($actual -eq $expected) { "OK" } else { "MISMATCH" }
```

- [ ] ถอดรหัสด้วย private key ที่เก็บไว้นอกเครื่อง/นอก GitHub

```powershell
age --decrypt --identity "$env:USERPROFILE\age-key.txt" `
  --output backup-....tar.gz backup-....tar.gz.age
tar -tzf backup-....tar.gz
```

- [ ] ตรวจว่าใน archive มี `schema.sql` และ `data.sql`
- [ ] ตรวจว่าใน `data.sql` มี `INSERT INTO "public"."messages"` (ถ้าฐานข้อมูลยังว่าง ให้ข้ามข้อนี้)
- [ ] เก็บไฟล์ `.age` ที่ดาวน์โหลดไว้ 1 ชุดเป็นตัวอย่างอ้างอิง (ไม่ต้อง commit)

### 6.3 พิสูจน์ว่า restore ได้จริง (ทำทันที ไม่รอ 3 เดือน)

- [ ] สร้างโปรเจกต์ Supabase ชั่วคราวชื่อ `wattcafe-restore-drill` (Free)
- [ ] คัดลอก connection string จาก **Connect** → **Session pooler** → URI
- [ ] เตรียม token ที่มีสิทธิ์ write ไว้ใน session: `$env:SUPABASE_ACCESS_TOKEN = "<token>"` (อย่าเก็บลงไฟล์)
- [ ] push schema จาก repo แอปเข้าโปรเจกต์ชั่วคราว

```powershell
git clone https://github.com/jatnipit/wattcafe-pos.git
cd wattcafe-pos
npx supabase link --project-ref <TEMP_REF>
npx supabase db push
```

- [ ] นำเข้า `data.sql` ด้วย `psql` ใน Docker (ไม่ต้องติดตั้ง PostgreSQL เพิ่ม)

```powershell
docker run --rm -v "${PWD}:/work" -w /work postgres:17-alpine `
  psql "<TARGET_DB_URL>" -v ON_ERROR_STOP=1 -f data.sql
```

- [ ] เปิด SQL Editor ของโปรเจกต์ชั่วคราวแล้วเทียบจำนวนแถวกับตอน backup

```sql
select 'messages' as table_name, count(*) from public.messages;
```

- [ ] ลบโปรเจกต์ชั่วคราวทิ้ง (Settings → General → Delete project) เพื่อไม่ให้เปลือง quota
- [ ] บันทึกวันที่ทดสอบลงใน README หรือ issue ของ repo นี้

---

## 7. ตั้งเวลาและตรวจสอบระยะยาว

- [ ] ตรวจว่า cron คือ `0 18 * * *` (01:00 Asia/Bangkok)
- [ ] จำว่า GitHub cron เป็นเวลา UTC และอาจล่าช้าได้ 15–30 นาที
- [ ] เปิด https://github.com/settings/notifications → หัวข้อ **Actions** → ติ๊ก **Send notifications for failed workflows only**
- [ ] ตรวจว่าอีเมลของบัญชี GitHub ยืนยันแล้ว (ถ้ายังไม่ยืนยันจะไม่ได้รับแจ้งเตือน)
- [ ] (ไม่บังคับ) ตั้ง secret `NOTIFY_WEBHOOK_URL` เป็น Discord หรือ Slack webhook เพื่อให้มีข้อความเข้าทันทีเมื่อล้มเหลว
- [ ] (ไม่บังคับ) ทดสอบเส้นทางแจ้งเตือน: แก้ variable `SUPABASE_PROJECT_REF` ให้ผิดชั่วคราว → Run workflow → ควรได้อีเมล/ข้อความ → คืนค่าให้ถูก
- [ ] ตั้งเตือนในปฏิทิน: ตรวจ backup เดือนละครั้ง
- [ ] ตั้งเตือนในปฏิทิน: ทดสอบ restore ทุก 3 เดือน
- [ ] ตั้งเตือนในปฏิทิน: หมุน token และตรวจอายุ age key ปีละครั้ง

> private repo ไม่ถูกปิด scheduled workflow หลังไม่มี activity 60 วัน (กฎนั้นมีเฉพาะ public repo)
> แต่ถ้า repo นี้ไม่ถูกใช้งานเลย GitHub อาจหยุด cron — การตั้งเตือนรายเดือนจึงยังจำเป็น

---

## 8. ความปลอดภัย

- [ ] เปิด 2FA ของบัญชี GitHub
- [ ] เปิด 2FA ของบัญชี Supabase และ Cloudflare
- [ ] ตรวจว่า repo `wattcafe-ops` เป็น private
- [ ] ไปที่ **Settings → Actions → General → Workflow permissions** เลือก **Read repository contents**
- [ ] ไม่เพิ่ม collaborator เว้นแต่จำเป็น
- [ ] ห้ามอัปโหลด dump เป็น artifact หรือ release ใน repo ใด ๆ
- [ ] เก็บ token และ R2 key ใน password manager
- [ ] เก็บ `age-key.txt` นอก GitHub: password manager + สำเนาออฟไลน์อีกหนึ่งที่ และไม่ส่งผ่านแชต
- [ ] หมุน token ก่อนหมดอายุทุกปี
- [ ] ตรวจว่าไฟล์ทุกไฟล์ใน R2 ลงท้าย `.age` (ไม่มี `.tar.gz` ที่อ่านได้วางอยู่)
- [ ] ตรวจว่า bucket ไม่ได้เปิด public access, custom domain หรือ `r2.dev` subdomain
- [ ] ตรวจว่า R2 token จำกัดเฉพาะ bucket นี้และมี TTL
- [ ] ตรวจว่า `backup.yml` ไม่มี secret ที่ระดับ workflow/job (secret อยู่เฉพาะ step ที่ใช้)
- [ ] ใช้ token คนละตัวกับงาน deploy — token นี้ห้ามมีสิทธิ์เขียน
- [ ] ตรวจว่า `.env` ไม่ถูก commit ใน repo นี้ (repo นี้ไม่ต้องใช้ `.env` เลย)

---

## 9. แก้ปัญหาที่พบบ่อย

| อาการ                                                | สาเหตุ                                               | วิธีแก้                                                                                                                    |
| ---------------------------------------------------- | ---------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------- |
| `ProjectRefNotLinkedError`                           | `supabase link` ไม่สำเร็จ                            | ตรวจ `SUPABASE_ACCESS_TOKEN` และ `SUPABASE_PROJECT_REF`                                                                    |
| `401`                                                | token ผิดหรือหมดอายุ                                 | สร้าง token ใหม่แล้วอัปเดต secret                                                                                          |
| `403` + `missing_permissions`                        | token ขาดสิทธิ์                                      | สร้าง token ใหม่พร้อม Project Settings, API Keys, API Key Secrets, Database (Read)                                         |
| `permission denied to alter role cli_login_postgres` | ไม่มี `SUPABASE_DB_PASSWORD`                         | ใส่ secret `SUPABASE_DB_PASSWORD`                                                                                          |
| `connection timed out` ตอน link หรือ dump            | runner ไม่มี IPv6                                    | อย่าใส่ `--skip-pooler` (workflow ใช้ pooler เป็นค่าเริ่มต้น) ถ้าเพิ่มเองให้เอาออก                                         |
| `x-amz-checksum-... not implemented` จาก R2          | AWS CLI v2 ส่ง checksum แบบใหม่                      | ตั้ง `AWS_REQUEST_CHECKSUM_CALCULATION` และ `AWS_RESPONSE_CHECKSUM_VALIDATION` เป็น `when_required` (workflow ตั้งไว้แล้ว) |
| `AccessDenied` จาก R2                                | key ผิดหรือ scope ไม่ตรง bucket                      | ตรวจ `R2_ACCESS_KEY_ID`, `R2_SECRET_ACCESS_KEY`, `R2_ENDPOINT`, `R2_BUCKET`                                                |
| `No such bucket`                                     | ชื่อ bucket หรือ endpoint ผิด                        | เทียบค่ากับหน้า R2 อีกครั้ง                                                                                                |
| checksum ไม่ตรงตอนดาวน์โหลด                          | ไฟล์เสียหรือโหลดไม่ครบ                               | ดาวน์โหลดใหม่แล้วเทียบอีกครั้ง                                                                                             |
| ขนาดบน R2 ไม่ตรงกับต้นฉบับ                           | upload ขาดหรือถูกตัด                                 | ดู log step **Upload to R2** แล้วรันใหม่                                                                                   |
| `age: ... no identity matched any of the recipients` | private key ไม่ตรงกับตอน backup                      | ใช้ `age-key.txt` ที่สร้างคู่กับ `BACKUP_AGE_RECIPIENT` ตัวที่ใช้อยู่                                                      |
| `age: ... invalid recipient`                         | `BACKUP_AGE_RECIPIENT` ว่างหรือผิด                   | ใส่ variable เป็น `age1...` (ไม่มีช่องว่าง/ขึ้นบรรทัดใหม่)                                                                 |
| `404` ตอนโหลด `checksums.txt`                        | version ที่ pin ไม่มีไฟล์ checksum                   | เลือก CLI version ที่มี `checksums.txt` ในหน้า release                                                                     |
| `duplicate key` ตอน restore                          | รัน `data.sql` ซ้ำ หรือชนตาราง `supabase_migrations` | ใช้ฐานข้อมูลว่างหลัง push migration หรือลบแถวใน `supabase_migrations.schema_migrations` ก่อน                               |
| dump มีแต่ schema ไม่มีข้อมูล                        | `--data-only` ไม่ได้รัน                              | ตรวจ step **Dump schema and data** ใน log                                                                                  |

---

## 10. ตรวจว่าครบ

- [ ] repo `wattcafe-ops` เป็น private
- [ ] มี `.github/workflows/backup.yml`
- [ ] มี secret ครบ 4 ตัว (และ `NOTIFY_WEBHOOK_URL` ถ้าใช้แจ้งเตือน)
- [ ] มี variable ครบ 4 ตัว
- [ ] R2 bucket เป็น private และมี lifecycle 90 วัน
- [ ] R2 token จำกัดเฉพาะ bucket
- [ ] มี age key และ private key เก็บนอก GitHub อย่างน้อย 2 ที่
- [ ] รัน workflow แบบ manual ผ่าน และมี object `.tar.gz.age` ใน R2
- [ ] ดาวน์โหลด backup แล้วตรวจ sha256 ผ่าน
- [ ] ถอดรหัสและเปิด archive ได้
- [ ] ทดสอบ restore ลงโปรเจกต์ชั่วคราวผ่าน และลบโปรเจกต์นั้นแล้ว
- [ ] ไม่มี dump, plaintext archive, `age-key.txt` หรือ secret ถูก commit ใน repo
- [ ] ตั้งเตือนหมุน token และทดสอบ restore แล้ว
