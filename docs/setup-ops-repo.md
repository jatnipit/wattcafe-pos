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

## วิธีอ่านเอกสารนี้ (อ่านก่อน)

- คำสั่งในเอกสารนี้รันบน **เครื่อง Windows ของคุณเองใน PowerShell** ยกเว้นเนื้อหาใน `backup.yml` ซึ่งรันบน GitHub Actions
- `<...>` และ `....` เป็น **placeholder** ต้องแทนด้วยค่าจริง เช่น `<TEMP_REF>`, `<TARGET_DB_URL>`, `backup-....tar.gz.age` — อย่าก็อปเครื่องหมาย `<` `>` หรือ `....` ลงไปในคำสั่ง
- อย่าก็อปเครื่องหมายกำกับ code block (สาม backtick) หรือ backtick เดี่ยว `` ` `` ท้ายบรรทัดจากหน้าเว็บลงใน PowerShell เพราะจะทำให้ parser error — ในเอกสารนี้ใช้คำสั่งหลายบรรทัดแทนการต่อบรรทัดด้วย backtick
- PowerShell 5.1 ไม่รองรับ `&&` ให้แยกคำสั่งเป็นคนละบรรทัดหรือใช้ `;`
- ไฟล์ backup, ไฟล์ที่ถอดรหัสแล้ว และ `age-key.txt` **ห้ามอยู่ใน repo** (`wattcafe-pos` หรือ `wattcafe-ops`) ให้เก็บในโฟลเดอร์แยกนอก repo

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

| เก็บไว้ใน dump                                                                                                                     | ไม่เก็บ / หมายเหตุ                                                                                                                                                    |
| ---------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| DDL ของ schema `public` (ตาราง, ฟังก์ชัน, trigger, policy)                                                                          | DDL ของ schema ที่ Supabase จัดการเอง (`auth`, `storage`, `realtime`, `supabase_migrations` ฯลฯ) — ระบบสร้างใหม่ให้เอง                                                |
| ข้อมูลทุกแถวในตาราง `public`                                                                                                       | ไฟล์ใน Supabase Storage — ระบบนี้ไม่มีการอัปโหลดไฟล์                                                                                                                   |
| ข้อมูลในตาราง `auth.*` ที่ CLI dump มาด้วย (จาก CLI 2.122.0: `flow_state`, `users`, `identities`, `sessions`, `mfa_amr_claims`, `refresh_tokens`) | Edge Function — ระบบนี้ใช้ Cloudflare Workers ซึ่งมีโค้ดอยู่ใน git                                                                                                     |
|                                                                                                                                    | custom role — ระบบนี้ใช้ role มาตรฐานของ Supabase เท่านั้น                                                                                                            |

> **สำคัญ — ตรวจจาก backup จริงของ workflow นี้:** `schema.sql` มีเฉพาะ DDL ของ `public` แต่ `data.sql` (CLI 2.122.0) **มี INSERT ของตาราง `auth.*` ติดมาด้วย** แม้เอกสารตอนแรกจะเขียนว่าไม่เก็บ `auth.users`
> ผลคือ restore ต้อง import ลงโปรเจกต์ที่ **auth ว่างและยังไม่มีผู้ใช้** เท่านั้น ถ้า target มีผู้ใช้อยู่แล้วจะได้ `duplicate key` กลางทาง และไม่ต้องสร้างบัญชีซ้ำถ้า `data.sql` มี `INSERT INTO "auth"."users"` อยู่แล้ว
> session/refresh token เก่าที่ติดมาอาจใช้ไม่ได้หลัง restore — ให้ล็อกอินใหม่ (ดูวิธีรับมือในข้อ 6.3)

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
          # schema.sql มี DDL ของ public (managed schema ถูกตัดออก)
          # ส่วน data.sql ของ CLI 2.122.0 มีข้อมูล public และตาราง auth ติดมาด้วย (ดูข้อ 0)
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

> **คำศัพท์:** `TEMP_REF` = ref ของโปรเจกต์ชั่วคราว (ไม่ใช่ production) · `TARGET_DB_URL` = connection string ของโปรเจกต์ชั่วคราว (มีรหัสผ่านอยู่ใน URL) · `SUPABASE_ACCESS_TOKEN` = token แบบ read-write · `${PWD}` / `$PWD` = โฟลเดอร์ปัจจุบัน **ไม่ใช่รหัสผ่าน**

1. สร้างโปรเจกต์ Supabase ชั่วคราว จด `TEMP_REF` (จาก URL `dashboard/project/<TEMP_REF>`), DB password, `TARGET_DB_URL` (Connect → Session pooler → URI) และสร้าง access token ที่มีสิทธิ์ Database/Migrations read-write

2. clone repo แอปไปโฟลเดอร์แยก แล้ว push schema (ทางที่แนะนำ เพราะ RLS/policy/grant มาจาก migration)

```bash
git clone https://github.com/jatnipit/wattcafe-pos.git
cd wattcafe-pos
supabase link --project-ref <TEMP_REF>
supabase db push --linked
supabase migration list --linked   # remote ต้องครบทุก migration (เช่น 19/19)
```

> CLI 2.122.0 ต้องใส่ `--linked` กับ `supabase db push` ไม่งั้นจะไปที่ local stack (`127.0.0.1:54322`) และขึ้น `Local database is up to date`
> ตั้ง token ใน session ก่อน: PowerShell `$env:SUPABASE_ACCESS_TOKEN = "sbp_..."` หรือ bash `export SUPABASE_ACCESS_TOKEN="sbp_..."` (อย่าเก็บลงไฟล์)

3. แตก archive ในโฟลเดอร์ที่มี `data.sql` แล้วนำเข้าข้อมูล (ต้องเป็นฐานข้อมูลว่างหลัง push migration)

```bash
tar -xzf backup-....tar.gz
psql "$TARGET_DB_URL" -v ON_ERROR_STOP=1 -f data.sql
```

> ถ้าเครื่องไม่มี `psql` ใช้ Docker ได้ (mount โฟลเดอร์ที่มี `data.sql` แทนการใช้ `${PWD}`):
> `docker run --rm -v "<FOLDER_WITH_DATA_SQL>:/work" -w /work postgres:17-alpine psql "$TARGET_DB_URL" -v ON_ERROR_STOP=1 -f data.sql`
>
> **`data.sql` มี INSERT ของ `auth.*` ติดมาด้วย** (ดู "ข้อควรรู้") ถ้า import ล้มกลางทาง อย่ารันซ้ำทันที — ให้ truncate ตาราง `auth.*` ก่อน (SQL อยู่ในเอกสารหลักข้อ 6.3) หรือลบ/สร้างโปรเจกต์ชั่วคราวใหม่

4. ตรวจจำนวนแถวเทียบกับตอน backup **ใน SQL Editor ของโปรเจกต์ชั่วคราว** (ไม่ใช่ production และไม่ใช่ local)

```sql
select 'messages' as table_name, count(*) from public.messages
union all select 'orders', count(*) from public.orders
union all select 'users', count(*) from public.users;
```

5. บัญชีผู้ใช้: ถ้า `data.sql` มี `INSERT INTO "auth"."users"` ผู้ใช้จะถูก restore มาด้วย — **ไม่ต้องสร้างซ้ำ** ถ้า backup รุ่นที่ไม่มีข้อมูล auth ให้สร้างบัญชีใหม่ใน Supabase Auth (Google sign-in) แล้วผูกกับ `public.users` ด้วย SQL นี้

```sql
-- รันหลังผู้ใช้ล็อกอิน Google ครั้งแรก (หรือหลังสร้างบัญชีใน Dashboard)
update public.users u
set supabase_user_id = a.id
from auth.users a
where lower(a.email) = lower(u.email)
  and u.supabase_user_id is distinct from a.id;
```

## ทางสำรอง: restore จาก schema.sql

ใช้เมื่อ migration ใน repo แอปหาย หรือ schema ถูกแก้ด้วยมือ

```bash
psql "$TARGET_DB_URL" -v ON_ERROR_STOP=1 -f schema.sql
psql "$TARGET_DB_URL" -v ON_ERROR_STOP=1 -f data.sql
```

## ข้อควรรู้

- `schema.sql` ไม่มี DDL ของ schema ที่ Supabase จัดการเอง (`auth`, `storage`, `realtime`, `supabase_migrations` ฯลฯ) เพราะกู้คืนทับของที่ระบบสร้างไว้จะพัง — แต่ `data.sql` ของ CLI 2.122.0 **มีข้อมูลตาราง `auth.*`** ติดมาด้วย (users, identities, sessions ฯลฯ) ดังนั้น restore ต้องทำในโปรเจกต์ที่ auth ว่างและยังไม่มีผู้ใช้
- ถ้า `data.sql` มี `INSERT INTO "auth"."users"` แล้ว ผู้ใช้จะถูก restore มาด้วย ไม่ต้องสร้างบัญชีซ้ำ; ถ้า backup ไม่มีข้อมูล auth ค่อยสร้างบัญชีใหม่แล้วรัน SQL ผูกอีเมลด้านบน
- ไม่ได้ dump `--role-only` เพราะระบบนี้ใช้ role มาตรฐานของ Supabase (`anon`, `authenticated`, `service_role`) เท่านั้น
- ระบบนี้ไม่มีไฟล์ใน Storage และไม่มี Edge Function (deploy ผ่าน Cloudflare Workers ซึ่งมีโค้ดใน git)
- `data.sql` รันซ้ำไม่ได้ (duplicate key) ใช้กับฐานข้อมูลว่างหลัง push migration เท่านั้น (ต้องว่างทั้ง `public` และ `auth`)
- ถ้า `data.sql` ชนกับแถวใน `supabase_migrations.schema_migrations` ให้ลบแถวในตารางนั้นก่อนนำเข้า
- ถึง `data.sql` จะมีข้อมูล auth แต่ `public.users` ยังไม่ควรมี FK ไป `auth.users(id)` — ให้ใช้คอลัมน์ `supabase_user_id` เป็น uuid เปล่าแล้วผูกด้วย SQL ด้านบน เพราะ schema `auth` ระบบสร้างเองและอาจต่างกันข้ามโปรเจกต์/เวอร์ชัน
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
- [x] ตรวจ public key ที่คู่กับ private key (ต้องตรงกับ variable ใน GitHub):

  ```powershell
  age-keygen -y "$env:USERPROFILE\age-key.txt"
  ```

- [x] คัดลอก public key ที่ได้ (`age1...` — เปิดเผยได้ ไม่ใช่ความลับ) ไปใส่ variable `BACKUP_AGE_RECIPIENT` ในข้อ 5
- [x] เก็บ `age-key.txt` ใน password manager และสำเนาอีกที่ที่แยกจากกัน (USB ที่ไม่ได้ต่อเน็ต หรือพิมพ์ใส่ซอง)
- [x] ตรวจว่าไม่มีไฟล์นี้หลุดเข้า repo: `git status --short` ต้องไม่เห็น `age-key.txt` (เก็บ key นอก repo เช่น `C:\Key\wattcafe-ops\age-key.txt` ก็ได้ — ให้ใช้ path เดียวกันตลอด)
- [ ] ทดสอบถอดรหัสด้วยไฟล์นี้ในข้อ 6 (ถ้าถอดไม่ได้ แปลว่า key ไม่ตรงกับที่ใช้ตอน backup)

> **ถอดรหัสแล้วเจอ `age: error: no identity matched any of the recipients`** แปลว่า private key ที่ใช้ไม่ตรงกับ public key (`BACKUP_AGE_RECIPIENT`) ที่ workflow ใช้ตอน encrypt:
>
> 1. ดู public key ของ private key ที่มีอยู่ด้วย `age-keygen -y "<path ของ age-key.txt>"`
> 2. ดูค่า variable `BACKUP_AGE_RECIPIENT` ที่ GitHub repo `wattcafe-ops` → Settings → Secrets and variables → Actions → Variables
> 3. ถ้าไม่ตรงกัน ให้เลือก key **ตัวหลักตัวเดียว** แล้วแก้ variable `BACKUP_AGE_RECIPIENT` ให้เป็น public key ของตัวนั้น จากนั้น **Run workflow ใหม่** และดาวน์โหลด backup ชุดใหม่ (backup เก่าที่เข้ารหัสด้วย key เดิมจะถอดด้วย key ใหม่ไม่ได้)
> 4. อย่าสร้าง `age-key.txt` หลายไฟล์แล้วสับสน — ให้เหลือไฟล์เดียวและเก็บสำเนาใน password manager/USB
>
> ค่า public key (`age1...`) เปิดดู/เทียบได้ และไม่ใช่ความลับ แต่ **ห้ามพิมพ์หรือส่ง private key (`AGE-SECRET-KEY-...`)** ลงแชต ไฟล์ หรือ repo

> ถ้า private key หาย backup ทุกไฟล์จะอ่านไม่ได้ และระบบไม่มีการกู้ key ให้
> ถ้าต้องหมุน key: สร้างคู่ใหม่ เปลี่ยน variable แล้วรัน backup หนึ่งครั้ง — backup เก่ายังต้องใช้ key เก่าถอดจนหมดอายุตาม lifecycle (ถ้ายังมี key เก่าเก็บไว้)

---

## 6. ทดสอบรันครั้งแรก

### 6.1 รัน workflow

- [x] เปิด `wattcafe-ops` → **Actions**
- [x] เลือก workflow **Database backup**
- [x] กด **Run workflow** → เลือก branch `main` → **Run workflow**
- [x] เปิด log ของ run ล่าสุด
- [x] ตรวจว่า step **Verify dump** ผ่านและมีบรรทัด `uploaded s3://...` พร้อมขนาดไฟล์
- [x] เปิด R2 → bucket `wattcafe-backups` → เห็น object ใต้ `wattcafe/YYYY/MM/` และลงท้าย `.tar.gz.age`

### 6.2 ดาวน์โหลด ตรวจ checksum และถอดรหัส

**รันที่ไหน:** บนเครื่องคุณเองใน PowerShell ที่โฟลเดอร์สำหรับเก็บ backup — **ไม่ใช่** GitHub Actions, Supabase SQL Editor หรือโฟลเดอร์ repo (`wattcafe-pos` / `wattcafe-ops`) เพราะไฟล์ dump มีข้อมูลลูกค้าและห้ามหลุดเข้า git

1. สร้างโฟลเดอร์นอก repo แล้วเข้าไป (ตัวอย่าง)

   ```powershell
   New-Item -ItemType Directory -Force "$env:USERPROFILE\wattcafe-backup-drill" | Out-Null
   Set-Location "$env:USERPROFILE\wattcafe-backup-drill"
   ```

2. ดาวน์โหลดทั้ง `.tar.gz.age` และ `.sha256` จาก Cloudflare Dashboard → R2 → bucket `wattcafe-backups` → `wattcafe/YYYY/MM/` → เลือก object → **Download** ลงโฟลเดอร์เดียวกัน (หรือใช้ `aws s3 cp` ถ้าติดตั้ง AWS CLI) — **อย่าเปลี่ยนชื่อไฟล์**

3. ตรวจว่ามีไฟล์จริงก่อนรันคำสั่งถัดไป

   ```powershell
   Get-ChildItem
   ```

4. ตรวจ checksum, ถอดรหัส และดูรายชื่อใน archive — บล็อกนี้หาไฟล์ `.tar.gz.age` ให้เอง ไม่ต้องพิมพ์ชื่อไฟล์จริง (ใช้ได้กับ PowerShell 5.1)

   ```powershell
   $file = Get-ChildItem -Filter "*.tar.gz.age" | Select-Object -First 1
   if (-not $file) { throw "ไม่พบไฟล์ .tar.gz.age ในโฟลเดอร์นี้ — ดาวน์โหลดจาก R2 ก่อน" }
   "file: $($file.Name)"

   $expected = (Get-Content ($file.FullName + ".sha256")).Split(" ")[0]
   $actual = (Get-FileHash $file.FullName -Algorithm SHA256).Hash.ToLower()
   "expected: $expected"
   "actual  : $actual"
   if (-not $expected -or -not $actual) { throw "checksum ว่าง — ตรวจว่ามีไฟล์ .sha256 อยู่ข้าง ๆ" }
   if ($actual -eq $expected) { "checksum OK" } else { throw "checksum MISMATCH" }

   $out = Join-Path $file.DirectoryName ($file.Name -replace '\.age$', '')
   age --decrypt --identity "$env:USERPROFILE\age-key.txt" --output $out $file.FullName
   if ($LASTEXITCODE -ne 0) { throw "age decrypt ไม่สำเร็จ (exit $LASTEXITCODE) — key ไม่ตรงกับ BACKUP_AGE_RECIPIENT (ดูข้อ 5.2)" }
   "age exit code: $LASTEXITCODE"

   tar -tzf $out
   ```

   - ถ้าเก็บ private key ไว้ที่อื่น (เช่น `C:\Key\wattcafe-ops\age-key.txt`) ให้เปลี่ยน path หลัง `--identity` เป็น path นั้น
   - ถ้าขึ้น `age : The term 'age' is not recognized` ให้ปิดแล้วเปิด PowerShell ใหม่หลังติดตั้ง `winget install --id FiloSottile.age`
   - ถ้า `tar -tzf` error แปลว่าขั้น decrypt ไม่สำเร็จ (จะยังไม่มีไฟล์ `.tar.gz`)

5. ตรวจเนื้อใน archive และเก็บไฟล์ `.age` ไว้ 1 ชุดเป็นตัวอย่างอ้างอิง (ไม่ต้อง commit)

   ```powershell
   # ตรวจใน archive โดยไม่ต้องแตกไฟล์
   tar -xOzf $out schema.sql | Select-String 'record_incoming_message'
   tar -xOzf $out data.sql | Select-String 'INSERT INTO "public"."messages"'

   # หรือแตกไฟล์ออกมาเพื่อตรวจด้วย editor
   tar -xzf $out
   Get-ChildItem schema.sql, data.sql
   ```

   ต้องเห็น `schema.sql` และ `data.sql` ใน archive; `data.sql` มี `INSERT INTO "public"."messages"` (ถ้าฐานข้อมูลยังว่าง ให้ข้ามข้อนี้) และ **อาจมี `INSERT INTO "auth"."users"` ติดมาด้วย** ตามหมายเหตุข้อ 0

> **กับดักที่เคยเจอ:** ถ้าก็อป `$file = "backup-....tar.gz.age"` ตรง ๆ จะได้ `Get-Content : Cannot find path ...` และถ้าไม่เช็กค่าว่าง อาจเห็น `OK` หลอกเพราะ `$null -eq $null` เป็นจริง — ให้ใช้บล็อกที่หาไฟล์จริงข้างบน ซึ่ง throw ถ้าไม่พบไฟล์หรือ checksum ว่าง

### 6.3 พิสูจน์ว่า restore ได้จริง (ทำทันที ไม่รอ 3 เดือน)

**เป้าหมาย:** กู้ schema + data จาก backup ลงโปรเจกต์ Supabase **ชั่วคราว** แล้วเทียบจำนวนแถว — **ห้าม restore ทับ production**

**คำศัพท์ที่ต้องรู้**

- `TEMP_REF` = Project Ref ของโปรเจกต์ชั่วคราว (ดูจาก URL `https://supabase.com/dashboard/project/<TEMP_REF>`) — **ไม่ใช่** ref ของ production
- `TARGET_DB_URL` = connection string ของโปรเจกต์ชั่วคราวจาก **Connect → Session pooler → URI** (มี DB password ของ temp อยู่ใน URL) — ต้องใส่ในเครื่องหมายคำพูดใน PowerShell และอย่าแชร์/commit
- `SUPABASE_ACCESS_TOKEN` = token แบบ **read-write** (token read-only ของ backup ในข้อ 5.1 ใช้กับ `db push` ไม่ได้) — สร้างที่ https://supabase.com/dashboard/account/tokens → Generate new token → เลือก org/project ของ temp → เปิดสิทธิ์ Database/Migrations แบบ write
- `${PWD}` / `$PWD` = โฟลเดอร์ปัจจุบันของ PowerShell **ไม่ใช่รหัสผ่าน** — รหัสผ่านอยู่ใน `TARGET_DB_URL` เท่านั้น

- [x] สร้างโปรเจกต์ Supabase ชั่วคราวชื่อ `wattcafe-restore-drill` (Free) แล้วจด `TEMP_REF`, DB password และ `TARGET_DB_URL` (Free plan สร้างได้ 2 โปรเจกต์ active — ถ้าเต็มให้ลบ temp เก่าก่อน)
- [ ] เตรียม token write ไว้ใน session เดียวกับที่จะรันคำสั่ง (อย่าเก็บลงไฟล์):

  ```powershell
  $env:SUPABASE_ACCESS_TOKEN = "sbp_..."
  ```

- [x] clone repo แอปไปโฟลเดอร์แยก **นอก repo หลัก** (แนะนำ เพราะ `supabase link` จะเขียน ref ของโปรเจกต์ทับในโฟลเดอร์นั้น — ถ้าใช้ repo หลักที่ link production อยู่ จะเสี่ยงรันผิดโปรเจกต์):

  ```powershell
  New-Item -ItemType Directory -Force "$env:USERPROFILE\wattcafe-restore-drill" | Out-Null
  Set-Location "$env:USERPROFILE\wattcafe-restore-drill"
  git clone https://github.com/jatnipit/wattcafe-pos.git
  Set-Location .\wattcafe-pos
  npx supabase link --project-ref <TEMP_REF>
  ```

  `link` จะถาม DB password ของ temp project (ถ้าใช้ repo ที่มีอยู่แล้ว ต้อง `link` กลับเป็น production หลัง drill เสร็จ)

- [x] push schema เข้า temp project — **ต้องใส่ `--linked`**

  ```powershell
  npx supabase db push --linked
  npx supabase migration list --linked
  ```

  - CLI 2.122.0 ถ้ารัน `npx supabase db push` เฉย ๆ จะไปที่ **local stack** (`127.0.0.1:54322`) แล้วขึ้น `Local database is up to date` โดยไม่ได้แตะ cloud — ต้องมี `--linked` และ output ต้องขึ้น `Target: ... <TEMP_REF>`
  - `migration list --linked` ต้องเห็น remote ครบทุกตัว (ปัจจุบัน 19/19) ก่อนไปข้อถัดไป
  - ถ้าเจอ `403` / `missing_permissions` แปลว่า token ไม่มีสิทธิ์ write หรือไม่ครอบคลุม temp project

- [x] แตก archive ให้ได้ `data.sql` (ถ้ายังไม่ได้แตก) แล้ว import ด้วย `psql` ใน Docker (ไม่ต้องติดตั้ง PostgreSQL เพิ่ม)

  ```powershell
  # ที่โฟลเดอร์เก็บ backup
  Set-Location "$env:USERPROFILE\wattcafe-backup-drill"
  $tgz = Get-ChildItem -Filter "*.tar.gz" | Select-Object -First 1
  if (-not $tgz) { throw "ไม่พบไฟล์ .tar.gz — แตกไฟล์จาก archive ที่ถอดรหัสในข้อ 6.2 ก่อน" }
  tar -xzf $tgz.FullName
  Get-ChildItem data.sql

  # mount โฟลเดอร์ที่มี data.sql เข้า /work (ไม่ต้องใช้ ${PWD})
  docker run --rm -v "$env:USERPROFILE\wattcafe-backup-drill:/work" -w /work postgres:17-alpine psql "<TARGET_DB_URL>" -v ON_ERROR_STOP=1 -f data.sql
  ```

  - ถ้าเก็บ backup ไว้โฟลเดอร์อื่น (เช่น `C:\Users\tobea\Downloads\Backup`) ให้เปลี่ยน path หลัง `-v` เป็นโฟลเดอร์ที่มี `data.sql`
  - Docker Desktop ต้องเปิดอยู่ (ครั้งแรกจะดึง image `postgres:17-alpine`)
  - แทน `<TARGET_DB_URL>` ด้วย URI จริงของ temp project (มี password อยู่ในนั้น) — **`${PWD}` ไม่เกี่ยวกับ password**
  - `data.sql` ต้อง import ลงฐานข้อมูลว่างหลัง push migration ทั้ง `public` และ `auth` (ถ้า target มีผู้ใช้อยู่แล้วจะ duplicate key)

- [x] ถ้า import ล้มกลางทาง (เช่น เคยรัน `data.sql` ไปแล้วบางส่วน) ให้ล้างข้อมูล `auth` ใน **temp project** ก่อน import ใหม่ — ใน SQL Editor ของ temp project:

  ```sql
  truncate table
    auth.flow_state,
    auth.mfa_amr_claims,
    auth.refresh_tokens,
    auth.sessions,
    auth.identities,
    auth.users
  cascade;
  ```

  ทางเลือกที่สะอาดสุดคือลบ temp project ทิ้งแล้วสร้างใหม่ (แต่ต้อง link และเอา `TARGET_DB_URL` ใหม่)

- [x] เปิด SQL Editor ของ **โปรเจกต์ชั่วคราว** แล้วเทียบจำนวนแถวกับตอน backup (ไม่ใช่ production และไม่ใช่ local Docker)

  ```sql
  select 'users' as table_name, count(*) from public.users
  union all select 'orders', count(*) from public.orders
  union all select 'order_items', count(*) from public.order_items
  union all select 'messages', count(*) from public.messages
  union all select 'webhook_events', count(*) from public.webhook_events
  union all select 'menus', count(*) from public.menus
  union all select 'option_values', count(*) from public.option_values
  union all select 'line_link_attempts', count(*) from public.line_link_attempts;
  ```

  ต้องได้ค่าเท่ากับข้อมูลตอน backup (เช่น users 2, orders 3, order_items 4, messages 13, webhook_events 15, menus 4, option_values 3, line_link_attempts 2) และตาราง `auth.users` มีผู้ใช้กลับมาด้วยถ้า `data.sql` มี `INSERT INTO "auth"."users"`

- [x] ลบโปรเจกต์ชั่วคราวทิ้ง (Settings → General → Delete project) เพื่อไม่ให้เปลือง quota
- [x] ล้าง token ออกจาก session (`Remove-Item Env:SUPABASE_ACCESS_TOKEN`) และถ้าเป็น token ชั่วคราวให้ Revoke ที่หน้า Access Tokens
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

| อาการ                                                                                       | สาเหตุ / วิธีแก้                                                                                                                                                                                                                                                                                                                       |
| ------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `ProjectRefNotLinkedError`                                                                  | `supabase link` ไม่สำเร็จ — ตรวจ `SUPABASE_ACCESS_TOKEN`, `SUPABASE_PROJECT_REF` และรัน `link` ในโฟลเดอร์ repo ที่ถูกต้อง                                                                                                                                                                                                               |
| `401`                                                                                       | token ผิดหรือหมดอายุ — สร้าง token ใหม่แล้วอัปเดต secret/variable                                                                                                                                                                                                                                                                       |
| `403` + `missing_permissions`                                                               | token ขาดสิทธิ์ — backup ต้องมี Project Settings, API Keys, API Key Secrets, Database (Read); `db push` ต้องมี Database/Migrations แบบ write และ scope ครอบคลุมโปรเจกต์ปลายทาง                                                                                                                                                            |
| `permission denied to alter role cli_login_postgres`                                        | ไม่มี `SUPABASE_DB_PASSWORD` — ใส่ secret `SUPABASE_DB_PASSWORD`                                                                                                                                                                                                                                                                         |
| `connection timed out` ตอน link หรือ dump                                                   | runner ไม่มี IPv6 — อย่าใส่ `--skip-pooler` (workflow ใช้ pooler เป็นค่าเริ่มต้น)                                                                                                                                                                                                                                                       |
| `x-amz-checksum-... not implemented` จาก R2                                                 | AWS CLI v2 ส่ง checksum แบบใหม่ — ตั้ง `AWS_REQUEST_CHECKSUM_CALCULATION` และ `AWS_RESPONSE_CHECKSUM_VALIDATION` เป็น `when_required` (workflow ตั้งไว้แล้ว)                                                                                                                                                                            |
| `AccessDenied` จาก R2                                                                       | key ผิดหรือ scope ไม่ตรง bucket — ตรวจ `R2_ACCESS_KEY_ID`, `R2_SECRET_ACCESS_KEY`, `R2_ENDPOINT`, `R2_BUCKET`                                                                                                                                                                                                                           |
| `No such bucket`                                                                            | ชื่อ bucket หรือ endpoint ผิด — เทียบค่ากับหน้า R2 อีกครั้ง                                                                                                                                                                                                                                                                             |
| checksum ไม่ตรงตอนดาวน์โหลด                                                                 | ไฟล์เสียหรือโหลดไม่ครบ — ดาวน์โหลดใหม่แล้วเทียบอีกครั้ง                                                                                                                                                                                                                                                                                 |
| `checksum OK` แต่ไม่มีไฟล์จริง / `Get-Content : Cannot find path ... backup-....tar.gz.age`                   | ยังใช้ชื่อ placeholder `....` หรือไฟล์ไม่ได้อยู่ในโฟลเดอร์ปัจจุบัน — ใช้ `Get-ChildItem` ดูชื่อจริง หรือใช้บล็อกที่หาไฟล์อัตโนมัติในข้อ 6.2; ระวัง `$null -eq $null` ทำให้ขึ้น `OK` หลอก                                                                                |
| `age: ... no identity matched any of the recipients`                                        | private key ไม่ตรงกับ public key ที่ใช้ตอน encrypt — ดู public key ของ key ที่มีด้วย `age-keygen -y "<path>"` แล้วเทียบกับ variable `BACKUP_AGE_RECIPIENT`; แก้ variable เป็น key ตัวหลักแล้ว Run workflow ใหม่ (backup เก่าถอดด้วย key ใหม่ไม่ได้)                                                                                       |
| `age : The term 'age' is not recognized`                                                    | ยังไม่ติดตั้ง หรือ PATH ยังไม่โหลด — `winget install --id FiloSottile.age` แล้วปิด/เปิด PowerShell ใหม่; ตรวจด้วย `Get-Command age`                                                                                                                                                                                                   |
| `age: ... invalid recipient`                                                                | `BACKUP_AGE_RECIPIENT` ว่างหรือผิด — ใส่ variable เป็น `age1...` (ไม่มีช่องว่าง/ขึ้นบรรทัดใหม่)                                                                                                                                                                                                                                          |
| `tar.exe: Error opening archive: Failed to open '...tar.gz'`                               | ถอดรหัสไม่สำเร็จ จึงยังไม่มีไฟล์ `.tar.gz` — แก้ error ของ `age` ก่อน (ส่วนมากคือ key ไม่ตรง)                                                                                                                                                                                                                                           |
| `Target: local stack (127.0.0.1:54322)` / `Local database is up to date` ตอน `db push`      | ลืม `--linked` — CLI 2.122.0 default ไป local; รัน `npx supabase db push --linked` ใน clone ที่ link กับ temp project                                                                                                                                                                                                                   |
| `psql:data.sql:... ERROR: relation "public.line_link_attempts" does not exist`              | migrations ยังไม่ถูก push เข้า temp project (หรือต่อผิดโปรเจกต์) — ตรวจ `npx supabase migration list --linked` ต้องครบทุกตัวก่อน import; หลัง push สำเร็จให้ล้างข้อมูล `auth.*` ที่ import ค้างไว้แล้ว import `data.sql` ใหม่                                                                                                           |
| `duplicate key` ตอน restore                                                                 | รัน `data.sql` ซ้ำ/import ค้างจากรอบก่อน หรือชนตาราง `supabase_migrations` — ใช้ฐานข้อมูลว่างหลัง push migration; ถ้า import ล้มกลางทางให้ truncate `auth.*` 6 ตาราง (SQL ในข้อ 6.3) แล้ว import ใหม่; ถ้าชน `supabase_migrations.schema_migrations` ให้ลบแถวนั้นก่อน                              |
| `docker run ... -f data.sql` แล้วหา `data.sql` ไม่เจอ หรือเข้าใจว่า `${PWD}` คือ password | `${PWD}` = โฟลเดอร์ปัจจุบัน ไม่ใช่รหัสผ่าน — รหัสผ่านอยู่ใน `<TARGET_DB_URL>`; mount โฟลเดอร์ที่มี `data.sql` เข้า `/work` ตามตัวอย่างในข้อ 6.3                                                                                                                                                                                         |
| `404` ตอนโหลด `checksums.txt`                                                               | version ที่ pin ไม่มีไฟล์ checksum — เลือก CLI version ที่มี `checksums.txt` ในหน้า release                                                                                                                                                                                                                                             |
| dump มีแต่ schema ไม่มีข้อมูล                                                               | `--data-only` ไม่ได้รัน — ตรวจ step **Dump schema and data** ใน log                                                                                                                                                                                                                                                                    |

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
- [ ] ดาวน์โหลด backup แล้วตรวจ sha256 ผ่าน (hash ตรง ไม่ใช่ค่า null)
- [ ] ถอดรหัสด้วย private key ที่คู่กับ `BACKUP_AGE_RECIPIENT` สำเร็จ และเปิด archive เห็น `schema.sql` + `data.sql`
- [ ] `data.sql` มี `INSERT INTO "public"."messages"` (และรู้ว่า CLI 2.122.0 อาจมี `INSERT INTO "auth"."users"` ติดมาด้วย)
- [ ] ทดสอบ restore ลงโปรเจกต์ชั่วคราวผ่าน: `supabase db push --linked` สำเร็จ, `migration list --linked` ครบทุกตัว, import `data.sql` ไม่มี ERROR และจำนวนแถวตรงกับตอน backup
- [ ] ตรวจสอบบน temp project ไม่ใช่ production และลบโปรเจกต์ชั่วคราวนั้นแล้ว
- [ ] ไม่มี dump, plaintext archive, `age-key.txt` หรือ secret ถูก commit ใน repo
- [ ] ตั้งเตือนหมุน token และทดสอบ restore แล้ว
