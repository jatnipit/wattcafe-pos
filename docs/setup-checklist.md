# Setup บริการภายนอก (ทำด้วยมือ)

เอกสารนี้คือรายการสิ่งที่ **คุณต้องทำเอง** ก่อนและระหว่างสร้างระบบ เพราะเป็นขั้นตอนที่ agent ทำแทนไม่ได้ (สร้างบัญชี, กดยืนยันในหน้าจอ, คัดลอกกุญแจ)

ติ๊ก `- [ ]` เป็น `- [x]` เมื่อทำเสร็จ แล้วบอก agent ว่าทำถึงข้อไหน

- ทุกอย่างในเอกสารนี้ใช้แผนฟรีทั้งหมด ค่าใช้จ่าย 0 บาท
- ใช้เวลารวมประมาณ 60–90 นาที (รอ Supabase สร้างโปรเจกต์นานสุด)
- ทำไม่จบในรอบเดียวได้ กลับมาทำต่อได้ตลอด ไม่มีอะไรเสียหาย

---

## ก่อนเริ่ม: ต้องมีอะไรในเครื่อง

- [x] **Docker Desktop** เปิดอยู่ (ใช้รัน Supabase local สำหรับเทสต์) — ตรวจด้วย `docker info`
  - Docker Desktop บน Windows ใช้ Linux containers จึงต้องเปิด **WSL2** ก่อน ถ้า `wsl --status` ยังบอกว่า "WSL2 is not supported" ให้รัน `wsl --install --no-distribution` ใน PowerShell as Administrator แล้วรีสตาร์ท 1 ครั้ง (ทำแล้ว 31 ต.ค. 2026)
- [x] **Node.js** ติดตั้งแล้ว (มีอยู่: v26.13.0)
- [x] **Git Bash** ใช้ได้ที่ `C:\Program Files\Git\bin\bash.exe` (มีอยู่)
  - หมายเหตุ: `bash` ที่อยู่ใน PATH คือ WSL ซึ่งยังไม่ได้ติดตั้ง ถ้าเจอ error แปลก ๆ ให้เรียก Git Bash ตรง ๆ
- [x] **GitHub CLI (`gh`)** — ยังไม่มีในเครื่อง ติดตั้งด้วย `winget install --id GitHub.cli` แล้วเปิด terminal ใหม่
  - ใช้สำหรับส่งค่าเข้า GitHub Actions (ข้อ 6) ถ้าไม่อยากติดตั้ง ข้ามได้แล้วไปตั้ง secret ในหน้าเว็บเอง

**ทำไมต้องมี:** สามข้อแรกปลดล็อก ticket 01 (รันบนเครื่อง) ส่วน `gh` ปลดล็อก ticket 12 (backup)

---

## 1. Supabase: สร้างโปรเจกต์ production

**ปลดล็อก:** ticket 02, 03, 12
**หน้าเว็บ:** https://supabase.com/dashboard/projects

- [x] สมัคร/ล็อกอิน Supabase ด้วยบัญชี GitHub หรือ Google
- [x] กด **New project**
- [x] ตั้งชื่อ `wattcafe-pos`
- [x] เลือก Region **Southeast Asia (Singapore)** — ใกล้ไทยที่สุด ลด latency
- [x] ตั้ง **Database Password** ให้ยาวและสุ่ม แล้วเก็บลง password manager ทันที
  - สำคัญ: หน้านี้แสดงรหัสครั้งเดียว ถ้าหายต้อง reset ซึ่งจะกระทบ connection string
- [x] รอจนสถานะเป็น **Active** (ประมาณ 2 นาที)
- [x] คัดลอก **project ref** จาก URL: `dashboard/project/<ref>` (ref คือชุดอักษร 20 ตัว)
- [ ] จดบันทึก:

```
SUPABASE_PROJECT_REF  =
SUPABASE_DB_PASSWORD  = (เก็บใน password manager)
SUPABASE_URL          = https://<ref>.supabase.co
```

**ตรวจว่าเสร็จ:** เปิด `https://<ref>.supabase.co/rest/v1/` แล้วได้ JSON กลับมา (ไม่ใช่ error)

---

## 2. Supabase: เอา API keys

**ปลดล็อก:** ticket 01 (ตอนต่อกับ hosted), 02, 03
**หน้าเว็บ:** `https://supabase.com/dashboard/project/<ref>/settings/api-keys`
(โปรเจกต์เก่าอาจอยู่ที่ `Settings → API`)

- [x] คัดลอก **Project URL** แล้วเทียบกับ `SUPABASE_URL` ที่จดไว้ในข้อ 1 ต้องตรงกัน
- [x] คัดลอก **anon / publishable key** (ขึ้นต้นด้วย `eyJ...` หรือ `sb_publishable_...`)
- [x] คัดลอก **service_role / secret key** (ขึ้นต้นด้วย `eyJ...` หรือ `sb_secret_...`)

```
NEXT_PUBLIC_SUPABASE_URL       = https://<ref>.supabase.co
NEXT_PUBLIC_SUPABASE_ANON_KEY  =
SUPABASE_SERVICE_ROLE_KEY      =
```

> ⚠ `service_role` ข้าม RLS ทั้งหมด ห้ามหลุดไปฝั่งเบราว์เซอร์หรือขึ้น git เด็ดขาด

- [x] เขียนค่าทั้งสามลง `.env.hosted` ด้วยตัวเอง (ดูวิธีในหัวข้อ "เขียนไฟล์ `.env` ด้วยตัวเอง" ท้ายเอกสาร)
- [x] อย่าส่งค่าลับในแชต — agent ไม่อ่านและไม่เขียนไฟล์ `.env` ใด ๆ เว้น `.env.example` (กฎใน `AGENTS.md`)

---

## 3. Google Cloud: OAuth consent screen

**ปลดล็อก:** ticket 02
**หน้าเว็บ:** https://console.cloud.google.com/

- [x] สร้างโปรเจกต์ใหม่ชื่อ `wattcafe-pos`
- [x] เปิด **APIs & Services → OAuth consent screen**
  - ใน console เวอร์ชันใหม่เมนูนี้อยู่ในชื่อ **Google Auth Platform**
- [x] เลือก **User type: External** (Internal ต้องมี Google Workspace องค์กร)
- [x] กรอกชื่อแอป `Watt Cafe POS` และอีเมลสนับสนุน (อีเมลคุณ)
- [x] เลือก scopes เฉพาะ 3 ตัวนี้ ไม่ต้องเพิ่มอะไร:
  - `openid`
  - `.../auth/userinfo.email`
  - `.../auth/userinfo.profile`
  - เพิ่ม scope อื่นเมื่อไร Google อาจบังคับให้ผ่านการตรวจสอบนานเป็นสัปดาห์
- [x] เพิ่ม **Test users**: อีเมล Google ของเจ้าของร้านและพนักงานทุกคนที่จะใช้ระบบ
  - สถานะ Testing ยอมรับเฉพาะอีเมลในลิสต์ นี่คือด่านที่หนึ่งของ allowlist
  - โควตาสูงสุด 100 test users ซึ่งเกินพอสำหรับร้านเดียว
- [x] ยังไม่ต้องกด Publish to production

**หมายเหตุ:** แอปที่ขอแค่ email/profile/openid ไม่ต้องผ่าน Google verification และ authorization ของ test user **ไม่หมดอายุใน 7 วัน** (ข้อยกเว้นนี้ระบุไว้ในเอกสาร Google)

---

## 4. Google Cloud: สร้าง OAuth client

**ปลดล็อก:** ticket 02
**หน้าเว็บ:** https://console.cloud.google.com/apis/credentials

- [x] กด **Create credentials → OAuth client ID**
- [x] Application type: **Web application**
- [x] **Authorized JavaScript origins** เพิ่ม:
  - [x] `http://localhost:3000`
  - [x] `http://127.0.0.1:3000`
- [x] **Authorized redirect URIs** เพิ่ม 2 บรรทัดนี้ (คัดลอกจาก Supabase จะแม่นสุด):
  - [x] `http://127.0.0.1:54321/auth/v1/callback` (สำหรับ Supabase local — ต้องตรงกับ `redirect_uri` ใน `supabase/config.toml`)
  - [x] `https://<ref>.supabase.co/auth/v1/callback` (สำหรับ production)
- [x] กด Create แล้วคัดลอก **Client ID** และ **Client secret**

```
GOOGLE_CLIENT_ID      =
GOOGLE_CLIENT_SECRET  =
```

> URL ของ Cloudflare Workers จะมาเพิ่มใน **Authorized JavaScript origins** ตอนข้อ 8.2 หลังจาก deploy เสร็จ ส่วน **Authorized redirect URIs** ไม่ต้องเพิ่ม URL ของ Worker เพราะ Google redirect กลับมาที่ Supabase (`https://<ref>.supabase.co/auth/v1/callback`) ก่อนเสมอ
>
> ค่า local callback ข้างบนถูกใช้โดย `[auth.external.google]` ใน `supabase/config.toml` ซึ่งเปิด `skip_nonce_check = true` ให้แล้ว (จำเป็นสำหรับ Google sign-in บน local) ถ้าแก้ `redirect_uri` ใน config ต้องแก้ใน Google Cloud ให้ตรงกันเป๊ะ

---

## 5. Supabase Auth: เปิด Google และปิด signup

**ปลดล็อก:** ticket 02
**หน้าเว็บ:** `https://supabase.com/dashboard/project/<ref>/auth/providers`

- [x] เปิด provider **Google**
- [x] วาง Client ID และ Client secret จากข้อ 4
- [ ] คัดลอก **Callback URL** ที่หน้านี้แสดง แล้วเทียบกับ redirect URI ในข้อ 4 ต้องตรงกันเป๊ะ
  - ถ้าไม่ตรง จะได้ error `redirect_uri_mismatch` ตอนล็อกอิน
- [x] กด Save

**หน้าเว็บ:** `https://supabase.com/dashboard/project/<ref>/auth/sign-in`

- [x] ปิด **Allow new users to sign up**
  - ผลคือ "มีแต่บัญชีที่มีอยู่แล้วเท่านั้นที่ล็อกอินได้" ซึ่งเป็นกลไกหลักของ ADR-0004
- [ ] ตั้ง **Site URL** เป็น URL ของ Workers — ทำในข้อ 8.2 หลัง deploy เสร็จ
- [x] เพิ่ม `http://localhost:3000` ใน Redirect URLs สำหรับ dev

**ตรวจว่าเสร็จ:** ลองล็อกอินด้วยอีเมลที่ยังไม่มีในระบบ ต้องถูกปฏิเสธ (จะทดสอบจริงตอน ticket 02)

---

## 5.1 เปิด Google provider บน Supabase local

**ปลดล็อก:** ticket 02 (ทดสอบล็อกอินบนเครื่อง)
**ไฟล์:** `supabase/config.toml` (เปิด provider แล้ว) + `.env` ที่ root (คุณสร้างและใส่ค่าเอง)

`supabase/config.toml` มีบล็อก `[auth.external.google]` ที่ `enabled = true` แล้ว แต่ Supabase CLI จะแทนค่า `env(GOOGLE_CLIENT_ID)` / `env(GOOGLE_CLIENT_SECRET)` จากไฟล์ **`.env` ที่ root โปรเจกต์เท่านั้น** ไม่ได้อ่าน `.env.local` (ไฟล์นั้นใช้กับ Next.js) ถ้าไม่พบค่า CLI จะส่งข้อความ `env(GOOGLE_CLIENT_ID)` ไปให้ GoTrue ตรง ๆ แล้วล็อกอินจะพัง

- [x] สร้างไฟล์ `.env` ใหม่ที่ root โปรเจกต์ (ระดับเดียวกับ `package.json`) แล้วพิมพ์สองบรรทัดนี้ด้วยค่าจากข้อ 4 (ค่าเดียวกับที่ใช้ใน `.env.hosted`)

  ```
  GOOGLE_CLIENT_ID=...
  GOOGLE_CLIENT_SECRET=...
  ```

  - ไฟล์ `.env` ถูก gitignore อยู่แล้ว (`git status --short` ต้องไม่เห็น)
  - ไม่ต้องคัดลอกทั้ง `.env.example` มาก็ได้ ใส่เฉพาะสองบรรทัดนี้พอ

- [x] ตรวจว่า `.env` บันทึกเป็น UTF-8 **without BOM** (กับดักข้อ 8)
- [x] รันคำสั่งนี้ในโฟลเดอร์โปรเจกต์ เพื่อให้ GoTrue โหลด config ใหม่

  ```powershell
  npx supabase stop
  npx supabase start
  ```

- [x] เปิด `http://localhost:3000` แล้วกดล็อกอินด้วย Google ต้องผ่านและกลับมาที่กระดาน

**ถ้ายังไม่ผ่าน:**

- `Unsupported provider: provider is not enabled` → ยังไม่ได้ restart หลังแก้ `config.toml` หรือ CLI อ่าน `.env` ไม่ได้ (ไฟล์มี BOM / ชื่อตัวแปรสะกดผิด / ไฟล์อยู่ผิดที่)
- `redirect_uri_mismatch` → ค่าใน Google Cloud ข้อ 4 ไม่ตรงกับ `http://127.0.0.1:54321/auth/v1/callback`
- `invalid_client` หรือหน้าจอ Google ฟ้อง client ไม่ถูกต้อง → `GOOGLE_CLIENT_ID` / `GOOGLE_CLIENT_SECRET` ใน `.env` ว่างหรือสลับกัน

> production ไม่ได้อ่านบล็อกนี้จาก `config.toml` — ตั้ง provider ใน Supabase dashboard ตามข้อ 5 แยกกัน

---

## 6. สร้างบัญชี Super Admin ล่วงหน้า

**ปลดล็อก:** ticket 02
**หน้าเว็บ:** `https://supabase.com/dashboard/project/<ref>/auth/users`

- [x] กด **Add user → Create new user**
- [x] กรอกอีเมล Google ของเจ้าของร้าน
- [x] เปิด **Auto Confirm User** (ไม่ต้องส่งอีเมลยืนยัน)
- [x] กด Create

```
SUPER_ADMIN_EMAIL =
```

**หมายเหตุ:** สองขั้นนี้ทำให้อีเมลมีบัญชีอยู่ใน Supabase Auth เท่านั้น ยังไม่ทำให้เข้าใช้งานได้ เพราะบทบาท `Super Admin` อยู่ในฐานข้อมูลของแอป — ต้องทำข้อ 6.1 ต่อ

### 6.1 กำหนดบัญชี Super Admin ในฐานข้อมูลแอป

**ต้องมีก่อน:** `.env.local` จากข้อ 2 (ใช้ `NEXT_PUBLIC_SUPABASE_URL` + `SUPABASE_SERVICE_ROLE_KEY`)

- [x] รันสคริปต์นี้ในโฟลเดอร์โปรเจกต์ (สคริปต์เป็น idempotent รันซ้ำได้)

  ```powershell
  npm run auth:grant-super-admin -- owner@example.com "ชื่อเจ้าของร้าน"
  ```

- [x] ถ้าล็อกอินแล้วเจอ `Unsupported provider: provider is not enabled` ให้ทำข้อ 5.1 ก่อน
- [x] เปิด `http://localhost:3000` แล้วล็อกอินด้วย Google ต้องเห็นกระดานและเมนู "จัดการบัญชี"
- [x] ตรวจในตาราง `public.users` ว่ามีแถวของเจ้าของร้าน `role = super_admin` และ `supabase_user_id` ไม่ว่าง
  - ดูที่ **Table Editor → schema `public` → `users`** ไม่ใช่แท็บ **Authentication → Users**
  - หรือรันใน **SQL Editor**: `select email, role, status, supabase_user_id from public.users;`

**ทำไมไม่เห็นในแท็บ Authentication:** แท็บนั้นแสดง `auth.users` ซึ่งเป็นบัญชีล็อกอินของ Supabase (Google identity) ส่วนบทบาท `staff` / `super_admin` อยู่ใน `public.users` คนละตาราง ผูกกันด้วยอีเมลและ `supabase_user_id`

**สำหรับ production** ใช้ไฟล์ env ของ hosted แทน:

```powershell
node --env-file-if-exists=.env.hosted scripts/grant-super-admin.mjs owner@example.com "ชื่อเจ้าของร้าน"
```

> ใช้สคริปต์เดียวกันนี้กู้คืนสิทธิ์หลัง restore backup (คู่มือ `setup-ops-repo.md` อธิบายว่าตาราง `auth.users` ไม่ได้อยู่ใน dump จึงต้องสร้าง auth user ใหม่แล้วผูกด้วยอีเมล)

สคริปต์เป็น idempotent — ถ้า auth user มีอยู่แล้วจะใช้ตัวเดิมและอัปเดตแถว `public.users` ให้เป็น `super_admin` / `active`

### 6.2 เตรียมบัญชี Staff สำหรับพัฒนา (ไม่บังคับ)

**ต้องมีก่อน:** `.env.local` จากข้อ 2

- [ ] ใส่บัญชีที่ใช้บ่อยลง `.env.local` (ไม่ต้องส่งค่าในแชต)

  ```
  SUPER_ADMIN_EMAIL = owner@example.com
  DEV_STAFF_EMAILS  = staff1@example.com,staff2@example.com
  ```

- [ ] รันสคริปต์ seed (idempotent รันซ้ำได้ ไม่สร้างแถวซ้ำ)

  ```powershell
  npm run db:seed:dev-users
  ```

  ระบุบัญชีเฉพาะกิจได้ด้วย `--super-admin <email>` / `--staff <email>` — ถ้าใส่ flag อย่างน้อยหนึ่งตัว sẽใช้เฉพาะบัญชีที่ระบุ ไม่รวม env (Super Admin มีได้บัญชีเดียว ส่วน `--staff` ระบุซ้ำได้)

- [ ] ตรวจในตาราง `public.users` ว่ามีบัญชี `role = super_admin` หนึ่งแถว และ Staff ตามรายการ (Table Editor หรือ `select email, role, status from public.users;`)

`npm run db:reset` และ `npm test` เรียกสคริปต์นี้ต่อท้ายอัตโนมัติแบบ `--optional` บัญชีจึงกลับมาหลังฐานข้อมูล local ถูก reset หรือหลังเทสต์จบ (รวมกรณีเทสต์ล้ม) โดย:

- ข้ามทันทีเมื่อ `CI=true`
- ข้ามเมื่อยังไม่ตั้งค่า env หรือไม่มีบัญชี (คำสั่ง reset/เทสต์ไม่ล้ม)
- ไม่เขียนฐานข้อมูลที่ไม่ใช่ Supabase local: โหมด `--optional` จะข้าม ส่วนรันตรง ๆ จะ error เว้นแต่เพิ่ม `--allow-remote`

ชื่อที่แสดงเริ่มจากส่วนก่อน `@` เฉพาะตอนสร้างบัญชีใหม่ — การ seed ทับแถวเดิมจะไม่เขียนทับชื่อที่แก้ไว้ในหน้า `/admin` (แต่ `db:reset` / `npm test` ล้างตารางก่อน จึงกลับไปใช้ชื่อจากอีเมล)

> `npm run test:watch` ไม่ได้เรียก seed ต่อท้าย เพราะเทสต์จะ `truncate public.users` ทุกชุด — หลังเลิก watch ให้รัน `npm run db:seed:dev-users` เอง

---

## 7. LINE: สร้าง channel และเก็บกุญแจ

**ปลดล็อก:** ticket 03
**หน้าเว็บ:** https://developers.line.biz/console/

- [ ] สร้าง **Provider** ใหม่ ชื่อร้าน
- [ ] สร้าง channel ชนิด **Messaging API**
- [ ] กรอกชื่อร้าน, หมวดหมู่, อีเมล
- [x] ไปที่แท็บ **Basic settings** แล้วคัดลอก **Channel secret**
- [x] ไปที่แท็บ **Messaging API** เลื่อนหา **Channel access token** แล้วกด **Issue**
  - ถ้าไม่กด Issue จะไม่มี token ให้ใช้

```
LINE_CHANNEL_SECRET        =
LINE_CHANNEL_ACCESS_TOKEN  =
LINE_LINK_CODE_PEPPER      =
```

> ตั้งแต่ ticket 06 ระบบใช้ `LINE_CHANNEL_ACCESS_TOKEN` เฉพาะการตอบกลับด้วย reply token (ข้อความยืนยันการผูกบัญชี) และใช้ `LINE_LINK_CODE_PEPPER` เป็นกุญแจ HMAC ของรหัสผูก 6 หลัก ไม่มีการ push/multicast/broadcast (ADR-0009)
>
> - `LINE_LINK_CODE_PEPPER`: ตั้งเองเป็นข้อความสุ่มยาวอย่างน้อย 32 ตัวอักษร ห้ามใช้ซ้ำกับ secret อื่น และต้องใส่เป็น Worker secret ใน production (`npx wrangler secret put LINE_LINK_CODE_PEPPER`)
> - ตรวจว่าใช้งานได้: ล็อกอินเว็บ → เปิดหน้า "ผูก LINE" → กดสร้างรหัส ต้องได้รหัส 6 หลักโดยไม่ขึ้น error จากนั้นส่ง `ผูก <รหัส>` ในแชต OA และต้องได้ข้อความยืนยัน
> - ถ้าเปลี่ยน pepper รหัสผูกที่ออกไว้ก่อนหน้าจะใช้ไม่ได้ทั้งหมด (ผู้ใช้ขอรหัสใหม่ได้)

**หน้าเว็บ:** https://manager.line.biz/

- [x] ไปที่ **Settings → Response settings**
- [x] **ปิด Auto-reply messages**
- [x] **ปิด Greeting messages**

> ⚠ ห้ามข้ามสองข้อนี้ ถ้าเปิดไว้ LINE จะตอบลูกค้าเองด้วยถ้อยคำที่ร้านไม่ได้เลือก ซึ่งอยู่นอกการควบคุมของระบบ (ระบบตอบเองเฉพาะคำสั่งผูกบัญชีและคำสั่งรายการออเดอร์ด้วย reply token ตาม ADR-0009)

- [x] เปิด **Chat** ไว้ เพื่อให้ร้านพิมพ์ตอบลูกค้าเองได้ตามปกติ

> ยังไม่ต้องตั้ง Webhook URL ตอนนี้ — รอจน deploy เสร็จ (ข้อ 8)

### 7.1 ทดสอบบนเครื่องด้วย LINE API stub (ไม่บังคับ)

ใช้เมื่อต้องตรวจ payload ที่บอทจะส่งออกโดยไม่ยิง LINE จริง:

1. เปิด terminal แยก: `npm run dev:line-stub` (ค่าเริ่มต้น `http://127.0.0.1:3100`)
2. ใน `.env.local` ตั้ง `LINE_API_BASE_URL=http://127.0.0.1:3100` แล้ว restart `npm run dev`
3. เปิดอีก terminal: `npm run dev:line-sim -- --link <อีเมลบัญชี dev> --text "รายการออเดอร์" --assert-no-push`

ตรวจว่าใช้งานได้: sim ต้องพิมพ์ `reply=... push=0 multicast=0 broadcast=0` และ `✔ ไม่มีการเรียก push/multicast/broadcast` (ถ้า stub ไม่เห็นคำขอเลย sim จะฟ้อง `✖` แทนการผ่านแบบหลอก ๆ)

> เมื่อเลิกใช้ ให้ลบ `LINE_API_BASE_URL` ออกจาก `.env.local` หรือเว้นว่าง แล้ว restart dev server — **ห้ามตั้งค่านี้ใน `.env.hosted`** เพราะ production ต้องยิง `https://api.line.me` จริง (โค้ดยอมรับเฉพาะ host localhost/127.0.0.1/[::1])

### 7.2 Rich Menu 3 ปุ่ม (ทำด้วยมือ)

**ปลดล็อก:** ticket 12
**หน้าเว็บ:** https://manager.line.biz/ → เลือก OA ของร้าน → **Rich menu**

สร้าง Rich Menu ถาวรในแชต OA มี 3 ปุ่ม: **ออเดอร์ใหม่**, **กำลังส่ง** และ **เปิดกระดาน** โดยไม่ต้องใช้สคริปต์หรือ token ในเครื่อง

**เตรียมก่อนเริ่ม:**

- รูป `docs/assets/rich-menu.png` (2500×843 PNG, 40 KB) ที่ commit ไว้ — อัปโหลดไฟล์นี้ได้เลย
- URL กระดานจากข้อ 8.3: `https://<worker>` (ค่าจริงเขียนไว้ท้ายข้อ 8.3 แล้ว)
- คำสั่งข้อความสองตัวที่ระบบรองรับอยู่แล้ว: `รายการออเดอร์` และ `รายการกำลังส่ง`

**ขั้นตอน:**

- [x] เปิด https://manager.line.biz/ → เลือก OA ร้าน → เมนู **Rich menu** (ถ้าไม่เห็น ให้ดูใน LINE Developers Console → channel → Messaging API → Rich menu)
- [x] กด **Create rich menu**
- [x] ตั้งชื่อ `Watt Cafe Staff` และ Chat bar text `เมนูร้าน`
- [x] เลือกขนาด **Compact 2500×843** ให้ตรงกับรูป (ถ้าใช้รูป Large 2500×1686 ต้องใช้รูปขนาดนั้นจริง — ห้ามยืดรูป)
- [x] อัปโหลด `docs/assets/rich-menu.png`
- [x] แบ่งพื้นที่เป็น 3 ช่องเท่า ๆ กัน (ใช้เทมเพลต 3 คอลัมน์ หรือกำหนดพื้นที่เองให้เต็มความกว้าง) แล้วตั้ง action:
  - ช่องซ้าย **ออเดอร์ใหม่** → ชนิด **ข้อความ (Text)** → `รายการออเดอร์`
  - ช่องกลาง **กำลังส่ง** → ชนิด **ข้อความ (Text)** → `รายการกำลังส่ง`
  - ช่องขวา **เปิดกระดาน** → ชนิด **ลิงก์ (URL)** → `https://<worker>/?openExternalBrowser=1` และกรอก action label เช่น `เปิดกระดาน`
  - ถ้า UI ขอ action label ของปุ่มข้อความ ให้ใส่ `ออเดอร์ใหม่` / `กำลังส่ง` ตามชื่อปุ่ม
- [x] กด **Save** แล้วกด **Set as default** (หรือ "Display in chat") ให้เมนูแสดงกับทุกคน
- [x] เปิดแชต OA บนมือถือ ต้องเห็นเมนู 3 ปุ่ม (ถ้าไม่เห็น ให้ปิด/เปิดแชตหรือรอสักครู่)
- [ ] กด **ออเดอร์ใหม่** → แชตส่งข้อความ `รายการออเดอร์` แล้วได้ Flex รายการ Received; **กำลังส่ง** → ได้ Flex รายการ Delivering; **เปิดกระดาน** → เปิดเบราว์เซอร์นอก LINE
- [ ] บน **LINE for PC** ที่ไม่แสดง Rich Menu ให้พิมพ์ `รายการออเดอร์` หรือ `รายการกำลังส่ง` แทน

**ทำไมใช้ปุ่มข้อความ ไม่ใช่ postback:** OA Manager ตั้ง action ได้แค่ลิงก์/ข้อความ/คูปอง/Shop card — **postback มีเฉพาะเมื่อสร้างเมนูผ่าน Messaging API** การกดปุ่มข้อความจะทำให้ LINE ส่งคำสั่งนั้นในแชต (เห็นเป็นข้อความของผู้ใช้ 1 บับเบิล) แล้วบอทตอบด้วย reply token ตามปกติ; handler ตรวจคำสั่งก่อน intake คำสั่งจึงไม่ถูกสร้างเป็นออเดอร์

> ถ้าอนาคตต้องการ postback (ไม่ให้มีข้อความโผล่ในแชต) ต้องสร้างเมนูใหม่ผ่าน Messaging API และจะแก้ผ่าน OA Manager ไม่ได้ — LINE กำหนดว่าหนึ่ง Rich Menu ใช้ได้เครื่องมือเดียว

**เปลี่ยนรูปหรือแก้ปุ่มภายหลัง:** แก้ที่ Rich menu เดียวกันใน OA Manager (แก้รูป/พื้นที่/action) แล้ว Save ใหม่ ไม่ต้องสร้างเมนูซ้ำ — ถ้าสร้างเมนูชื่อซ้ำหลายอัน ให้ลบอันเก่าทิ้งแล้วตั้งอันใหม่เป็น default

**ข้อจำกัดของรูป (ถ้าออกแบบเอง):** PNG/JPEG กว้าง 800–2500 px สูง 250–1686 px อัตราส่วนกว้าง/สูง ≥1.45 และ ≤1MB ตัวอักษรไทยต้องอ่านง่าย

> Rich Menu ไม่แสดงบน LINE for PC ทุกเวอร์ชัน — คำสั่งข้อความจึงยังต้องใช้ได้เสมอ (ticket 12 AC)
> ไม่มีปุ่มยกเลิกบน LINE (ticket 11 = wontfix) และระบบไม่มีการ push ถึงใคร (ADR-0009)

### 7.3 ข้อมูลออเดอร์ในแชตและความเป็นส่วนตัว

ระบบนี้ทำงานในแชต 1:1 ระหว่าง OA กับบัญชี LINE ของ Staff ที่ผูกแล้วเท่านั้น (ADR-0009)

- **ใครเห็นข้อมูล:** เฉพาะบัญชี LINE ที่ผูกกับ Staff ที่ active ในฐานข้อมูล และเฉพาะคนที่เข้าถึงบัญชี LINE เครื่องนั้นได้ (มือถือ/แท็บเล็ตของร้าน) — ข้อความจากกลุ่ม/ห้องถูกเพิกเฉย ไม่บันทึก และไม่ตอบ
- **ข้อมูลที่บอทส่ง:** การ์ดออเดอร์แสดงเลขที่ วันเวลารับ (เวลาและวันที่ตาม Asia/Bangkok) ข้อความที่ลูกค้าส่งเข้ามาต่อกัน (ตัดที่ ~150 ตัวอักษร) จำนวนรายการ ยอดรวม และป้ายจับเมนูไม่ได้ พร้อมปุ่มแก้ไข/เปลี่ยนสถานะ — ไม่แสดงสถานะการชำระเงิน (ดูบนกระดาน) และ**อาจมีชื่อหรือข้อมูลลูกค้าที่อยู่ในข้อความต้นฉบับ** เพราะการ์ดตอบกลับในแชต 1:1 ของ Staff คนที่ส่งข้อความนั้นเข้ามาเอง
- **ข้อความต้นฉบับ:** ข้อความที่ร้านส่งต่อ (อาจมีชื่อ ที่อยู่ เบอร์โทรของลูกค้า) ยังอยู่ในแชตเพราะร้านเป็นผู้ส่งเอง ระบบเก็บข้อความนั้นในฐานข้อมูลเพื่อสร้างออเดอร์และล้างตามรอบ (ADR-0007) ไม่ได้ส่งต่อให้ใคร
- **ลูกค้าไม่ได้รับข้อความ:** ระบบไม่เรียก push, multicast หรือ broadcast และไม่ดึงโปรไฟล์ผู้ส่ง; ถ้า reply token ใช้ไม่ได้ ระบบบันทึก log แล้วเงียบ ไม่ส่งช่องทางอื่นแทน
- **ฝั่งเว็บ:** ต้องล็อกอิน Google ด้วยบัญชีที่ active และเห็นข้อมูลตามบทบาท; Super Admin เห็นและยกเลิกการเชื่อม LINE ของ Staff ได้
- **อายุข้อมูล:** ข้อความดิบ/ออเดอร์ในถังขยะถูกล้างเมื่อครบ 45 วัน และออเดอร์ที่ส่งแล้ว/ยกเลิกแล้วเมื่อครบ 1 ปี (ADR-0007)
- **ข้อควรระวัง:** เครื่องที่แชร์กันในร้านทำให้คนอื่นเห็นแชตได้ ให้ใช้รหัสล็อกหน้าจอและยกเลิกการเชื่อม LINE ของ Staff ที่ลาออกทันที; ห้ามพิมพ์ token หรือข้อมูลลูกค้าลงแชตกับ agent

---

## 8. Cloudflare: บัญชีและ deploy

**ปลดล็อก:** ticket 03
**หน้าเว็บ:** https://dash.cloudflare.com/

- [x] สมัคร/ล็อกอิน Cloudflare
- [x] ในเครื่อง รัน `npx wrangler login` แล้วกด Allow ในเบราว์เซอร์
- [x] คัดลอก **Account ID** จาก URL ของ dashboard หรือแถบด้านข้างของ Workers & Pages

```
CLOUDFLARE_ACCOUNT_ID =
```

Worker ถูก deploy แล้วที่ URL นี้ (ตรวจสถานะสดได้จาก `npx wrangler deployments list`):

```
https://wattcafe-pos.jatnipit-k.workers.dev
```

### 8.1 ใส่ Worker secrets (ทำด้วยมือ ในเครื่องคุณ)

แอปอ่านค่าที่เป็นความลับสองตัวจาก Worker secret ไม่ใช่จากไฟล์ `.env` หรือ build:

- `SUPABASE_SERVICE_ROLE_KEY` — ให้เซิร์ฟเวอร์เรียกฐานข้อมูล
- `LINE_CHANNEL_SECRET` — ตรวจลายเซ็น webhook

รันทีละคำสั่งใน PowerShell ที่โฟลเดอร์โปรเจกต์ แล้ววางค่าจาก `.env.hosted` ตอนมีข้อความให้ใส่ (ค่าจะไม่แสดงบนจอ)

```powershell
npx wrangler secret put SUPABASE_SERVICE_ROLE_KEY
npx wrangler secret put LINE_CHANNEL_SECRET
```

- [x] ใส่ `SUPABASE_SERVICE_ROLE_KEY` แล้ว
- [x] ใส่ `LINE_CHANNEL_SECRET` แล้ว

ตรวจว่าครบ (จะเห็นเฉพาะชื่อ ไม่เห็นค่า):

```powershell
npx wrangler secret list
```

- [x] เปิด `https://wattcafe-pos.jatnipit-k.workers.dev/api/admin/users` ในเบราว์เซอร์ ต้องได้ `401 {"error":{"code":"unauthenticated",...}}` (ไม่ใช่ `500 not configured`)
- [x] ทดสอบ webhook ด้วย `curl` หรือให้ LINE Verify ก็ได้ ต้องไม่ขึ้น `500 not configured`

### 8.2 ผูก URL กลับเข้าบริการอื่น (ทำด้วยมือ)

- [x] **Supabase → Authentication → URL Configuration → Site URL**: ใส่ `https://wattcafe-pos.jatnipit-k.workers.dev`
- [x] **Supabase → Redirect URLs**: เพิ่ม `https://wattcafe-pos.jatnipit-k.workers.dev/**` (หรืออย่างน้อย `/auth/callback`)
- [x] **Google Cloud → Authorized JavaScript origins**: ไม่บังคับสำหรับแอปนี้ — ข้ามได้
  - ใช้เฉพาะแอปที่เรียก Google Identity Services จากเบราว์เซอร์เอง ระบบนี้ทำ OAuth ฝั่งเซิร์ฟเวอร์ผ่าน Supabase จึงไม่ต้องใส่ Worker URL
  - ถ้าจะใส่เผื่อ: https://console.cloud.google.com/auth/clients → คลิก client ชนิด **Web application** → **Authorized JavaScript origins** → `https://wattcafe-pos.jatnipit-k.workers.dev` (ไม่มี `/` ปิดท้าย)
  - **Authorized redirect URIs** ต้องมี `https://<ref>.supabase.co/auth/v1/callback` ซึ่งเป็นของ Supabase ไม่ใช่ของ Worker
  - ห้ามใส่ `<worker>/auth/v1/callback` ที่ Google จะได้ `redirect_uri_mismatch`
- [x] **LINE Developers Console → channel → Messaging API → Webhook settings**
  - [x] ใส่ Webhook URL: `https://wattcafe-pos.jatnipit-k.workers.dev/api/line/webhook`
  - [x] กด **Verify** ต้องขึ้น Success
  - [x] เปิด **Use webhook**
  - [x] เปิด **Webhook redelivery** (LINE ปิดไว้โดยปริยาย การเปิดช่วยกู้ event ที่หลุด)

### 8.3 บันทึกตัวเลข CPU และ request

- [x] **Cloudflare dashboard → Workers & Pages → wattcafe-pos → Metrics** ดู CPU time ต่อ request และจำนวน request
- [x] บันทึกผลลง ticket 03 (`.scratch/pos-v1/issues/03-deploy-to-cloudflare-workers.md`)
- [x] ถ้า CPU เกิน 10 ms ต่อ request ให้จดทางเลือก (Workers Paid) ไว้ใน ticket

ผลวัดครั้งแรก (จาก trace ของการโหลดหน้าหนึ่งครั้ง):

```
CPU time          = 28 ms
request duration  = 42 ms
wall time         = 43 ms
asset requests    = 10
```

> ตัวเลข 28 ms สูงกว่าเพดาน Workers Free (10 ms CPU ต่อ request) แต่ตัวเลขนี้เป็น CPU time ของ invocation นั้น (ไม่ใช่ผลรวมของ 10 asset requests) กราฟ percentile ยืนยันค่ากลาง P50 23.64 ms, P90 157 ms, P99 232 ms โดย P99 ตรงกับช่วง deploy จึงน่าจะเป็น cold start

**ตรวจว่าถูกตัดเพราะ CPU หรือยัง:** Workers & Pages → `wattcafe-pos` → **Metrics → Errors → Invocation Statuses** ตั้งช่วง 24 ชั่วโมง/7 วัน แล้วดู **Exceeded CPU Time Limits**

- ไม่มี = อยู่ Free ต่อได้ แต่ต้องเฝ้าดู
- มีแม้ครั้งเดียว หรือค่าเฉลี่ยต่อ request เกิน 10 ms สม่ำเสมอ = ควรย้าย **Workers Paid 5 USD/เดือน**

> สถานะล่าสุด 2026-12-03: plan = Free, ไม่มี `Exceeded CPU Time Limits` จึงเลือกอยู่ Free ต่อและจะวัดซ้ำหลัง ticket 04 และ 07 เพราะเพิ่มงาน parse/render

```
APP_BASE_URL = https://wattcafe-pos.jatnipit-k.workers.dev
```

### 8.4 deploy ซ้ำเมื่อแก้โค้ด

```powershell
npm run deploy:vinext
```

คำสั่งนี้ build ด้วยค่าใน `.env.hosted` แล้ว deploy ขึ้น Worker เดิม (secrets ที่ตั้งไว้ไม่หาย)

> ข้อจำกัดแผนฟรีที่ควรรู้: `*.workers.dev` เป็นโดเมนทดลอง Cloudflare แนะนำให้ใช้เฉพาะโปรเจกต์ส่วนตัว/งานอดิเรก ถ้าต้องการโดเมนร้านจริงให้ผูก custom domain ทีหลังได้โดยไม่ต้องแก้โค้ด

---

## 9. GitHub secrets สำหรับ backup รายวัน

**ปลดล็อก:** ticket 12
**คู่มือละเอียด:** [setup-ops-repo.md](setup-ops-repo.md)

backup รันใน **private repo แยก** ชื่อ `wattcafe-ops` ไม่ใช่ repo นี้ เพราะไฟล์ dump มีข้อมูลลูกค้าและออเดอร์
คู่มือข้างบนครอบคลุมตั้งแต่สร้าง repo, สร้าง R2 bucket, ใส่ secrets/variables, จนถึงทดสอบ restore

สรุปสิ่งที่ต้องมีใน `wattcafe-ops`:

| ชนิด               | ชื่อ                                                                                        |
| ------------------ | ------------------------------------------------------------------------------------------- |
| Secret             | `SUPABASE_ACCESS_TOKEN`, `SUPABASE_DB_PASSWORD`, `R2_ACCESS_KEY_ID`, `R2_SECRET_ACCESS_KEY` |
| Secret (ไม่บังคับ) | `NOTIFY_WEBHOOK_URL` — Discord/Slack webhook แจ้งเมื่อ backup ล้มเหลว                       |
| Variable           | `SUPABASE_PROJECT_REF`, `R2_ENDPOINT`, `R2_BUCKET`, `BACKUP_AGE_RECIPIENT`                  |

**ทำไมต้องมี:** Supabase Free **ไม่มี backup อัตโนมัติเลย** ถ้าไม่ทำ dump รายวัน ข้อมูลออเดอร์หายถาวรเมื่อเกิดปัญหา

---

## 10. ปิดงาน: ตรวจว่าครบ

- [ ] `.env.hosted` มีค่าครบตามตาราง "ค่าทั้งหมดที่ต้องได้" ด้านล่าง (คุณเขียนเอง) และไม่ถูก commit (`.env*` ถูก gitignore แล้ว)
- [ ] `git status --short` ไม่แสดงไฟล์ `.env` ใด ๆ
- [ ] `wattcafe-ops` → Settings → Secrets and variables → Actions มี secret ครบ 4 ตัว และ variable ครบ 4 ตัว (ตามข้อ 9)
- [ ] Actions ของ `wattcafe-ops` รันแบบ manual ผ่าน และมีไฟล์ backup อยู่ใน R2
- [ ] LINE: auto-reply และ greeting ปิดทั้งคู่
- [ ] LINE: webhook Verify ผ่าน และ Use webhook เปิด
- [ ] LINE: Rich Menu 3 ปุ่มติดตั้งแล้ว (ข้อ 7.2) และกดได้ทั้ง 3 ปุ่ม
- [ ] Google: test users มีอีเมลของทุกคนที่จะใช้ระบบ
- [ ] Google: provider เปิดทั้ง local (ข้อ 5.1) และ production (ข้อ 5)
- [ ] Supabase: Allow new users to sign up ปิดอยู่
- [ ] สร้างบัญชี Super Admin ของเจ้าของร้านใน Supabase Auth (ข้อ 6) และผูกบทบาทในตาราง `public.users` ด้วย `npm run auth:grant-super-admin` (ข้อ 6.1)

### 10.1 ตรวจรับบนมือถือจริง

ทำหลัง deploy และตั้ง Rich Menu แล้ว ในแชต OA กับบัญชี LINE ของ Staff:

- [ ] **ผูกบัญชี:** เปิด `/account/line` บนมือถือ → ขอรหัส 6 หลัก → ส่ง `ผูก <รหัส>` ในแชต → ได้ข้อความยืนยันและกระดานเห็นว่าผูกแล้ว
- [ ] **รหัสผิด/หมดอายุ:** ส่ง `ผูก 000000` → ได้ข้อความแจ้ง ไม่ผูก และไม่สร้างออเดอร์
- [ ] **ผู้ส่งไม่ผูก:** ใช้ LINE อีกบัญชีที่ยังไม่ผูกส่งข้อความเข้า OA → ไม่มีข้อความตอบและไม่มีออเดอร์ใหม่ (ตั้งใจให้เงียบ)
- [ ] **ข้อความสร้างออเดอร์:** ส่งข้อความออเดอร์ 1 ข้อความ → ใบใหม่ขึ้นกระดานภายในไม่กี่วินาที; ระหว่างรอ ~5 วินาทีต้องเห็น loading indicator ในแชต; หลังหน้าต่างปิดได้ลิสต์ออเดอร์ตอบกลับ **ครั้งเดียว** และมีใบใหม่ในลิสต์
- [ ] **burst:** ส่งข้อความต่อกันหลายอันใน 5 วินาที → รวมเป็นใบเดียวและได้ลิสต์ครั้งเดียว ไม่ตอบซ้ำ
- [ ] **คำสั่ง:** พิมพ์ `รายการออเดอร์` → Flex Received; `รายการกำลังส่ง` → Flex Delivering; ข้อความอื่นที่มีคำสั่งปนอยู่ต้องถูกบันทึกเป็นออเดอร์ตามปกติ
- [ ] **ปุ่มแก้ไข:** เปิดจากมือถือแล้วต้องออกไปเบราว์เซอร์นอก LINE (`openExternalBrowser=1`) และหน้ารายละเอียดเปิดได้
- [ ] **พร้อมส่ง:** กดบนการ์ด Received → ใบย้ายไป Delivering, หายจากลิสต์ Received และได้ลิสต์ Received ใหม่; ตรวจว่ามี history (ใคร/เมื่อไร)
- [ ] **ส่งสำเร็จ:** กดบนการ์ด Delivering → เป็น Delivered, หายจากลิสต์กำลังส่ง; ตรวจ `delivered_at` และ history
- [ ] **การ์ดเก่า:** กดปุ่มเดิมซ้ำ/การ์ดที่ค้างอยู่ → ได้ข้อความ "สถานะหรือข้อมูลออเดอร์นี้เปลี่ยนไปแล้ว" พร้อมลิสต์ใหม่ ไม่เปลี่ยนสถานะซ้ำและไม่ error เงียบ
- [ ] **ยกเลิกบนเว็บเท่านั้น:** ไม่มีปุ่มยกเลิกใน LINE; ยกเลิกใบ Received ได้ด้วย Staff และใบ Delivering ได้เฉพาะ Super Admin พร้อมเหตุผลบนเว็บ ตาม ticket 11 (wontfix)
- [ ] **Rich Menu:** 3 ปุ่ม (ออเดอร์ใหม่/กำลังส่ง/เปิดกระดาน) ทำงานตามข้อ 7.2; บน LINE for PC ใช้คำสั่งข้อความแทน
- [ ] **ไม่มี push:** ตรวจด้วย `npm run dev:line-sim -- --assert-no-push` บนเครื่อง หรือดู log ว่าไม่มี `push/multicast/broadcast`; ลูกค้าไม่ได้รับข้อความใด ๆ
- [ ] **กลุ่ม:** เชิญ OA เข้ากลุ่มแล้วส่งข้อความ → ระบบไม่บันทึกและไม่ตอบ

---

## ค่าทั้งหมดที่ต้องได้ (สรุปในที่เดียว)

| ชื่อค่า                         | มาจาก                                | เก็บที่                       | ลับ |
| ------------------------------- | ------------------------------------ | ----------------------------- | --- |
| `SUPABASE_PROJECT_REF`          | URL ของโปรเจกต์                      | `.env.hosted` + ops variable  | ไม่ |
| `SUPABASE_DB_PASSWORD`          | ตอนสร้างโปรเจกต์ (ครั้งเดียว)        | `.env.hosted` + ops secret    | ใช่ |
| `NEXT_PUBLIC_SUPABASE_URL`      | Settings → API keys                  | `.env.hosted`                 | ไม่ |
| `NEXT_PUBLIC_SUPABASE_ANON_KEY` | Settings → API keys                  | `.env.hosted` + client bundle | ไม่ |
| `SUPABASE_SERVICE_ROLE_KEY`     | Settings → API keys                  | `.env.hosted` + Worker secret | ใช่ |
| `GOOGLE_CLIENT_ID`              | Google Cloud → Credentials           | `.env` (root) + `.env.hosted` | ไม่ |
| `GOOGLE_CLIENT_SECRET`          | Google Cloud → Credentials           | `.env` (root) + `.env.hosted` | ใช่ |
| `SUPER_ADMIN_EMAIL`             | อีเมลเจ้าของร้าน                     | `.env.hosted`                 | ไม่ |
| `DEV_STAFF_EMAILS`              | อีเมล Staff คั่นด้วย comma (ไม่บังคับ) | `.env.local` (seed dev)      | ไม่ |
| `LINE_CHANNEL_SECRET`           | LINE Basic settings                  | `.env.hosted` + Worker secret | ใช่ |
| `LINE_CHANNEL_ACCESS_TOKEN`     | LINE Messaging API tab               | `.env.hosted` + Worker secret | ใช่ |
| `LINE_LINK_CODE_PEPPER`         | ตั้งเองเป็นข้อความสุ่มยาว 32+ ตัวอักษร | `.env.hosted` + Worker secret | ใช่ |
| `LINE_API_BASE_URL`             | ตั้งเองเมื่อใช้ stub บนเครื่อง        | `.env.local` เท่านั้น         | ไม่ |
| `CLOUDFLARE_ACCOUNT_ID`         | Cloudflare dashboard                 | `.env.hosted`                 | ไม่ |
| `APP_BASE_URL`                  | หลัง deploy                          | `.env.hosted`                 | ไม่ |
| `SUPABASE_ACCESS_TOKEN`         | Account → Access tokens              | ops secret เท่านั้น           | ใช่ |
| `R2_ACCESS_KEY_ID`              | Cloudflare R2 API token              | ops secret เท่านั้น           | ใช่ |
| `R2_SECRET_ACCESS_KEY`          | Cloudflare R2 API token              | ops secret เท่านั้น           | ใช่ |
| `R2_ENDPOINT`                   | Cloudflare R2 Overview               | ops variable                  | ไม่ |
| `R2_BUCKET`                     | ตั้งเองตอนสร้าง bucket               | ops variable                  | ไม่ |
| `BACKUP_AGE_RECIPIENT`          | `age-keygen` (ข้อ 5.2 ของคู่มือ ops) | ops variable                  | ไม่ |

> `ops` ในตารางนี้หมายถึง private repo `wattcafe-ops` ตามข้อ 9 — ค่าเหล่านี้**ไม่**อยู่ใน `.env` ของ repo แอป

## `.env` สามไฟล์ที่ต้องแยกกัน

| ไฟล์          | ใช้เมื่อ                                                          | ค่า                                             | ใครเขียน    |
| ------------- | ----------------------------------------------------------------- | ----------------------------------------------- | ----------- |
| `.env`        | Supabase CLI แทนค่า `env()` ใน `config.toml` ตอน `supabase start` | `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET`      | คุณเขียนเอง |
| `.env.local`  | `npm run dev` และเทสต์บนเครื่อง                                   | ชี้ไป Supabase local (`http://127.0.0.1:54321`) | คุณเขียนเอง |
| `.env.hosted` | อ้างอิงค่าจริงของ production                                      | ชี้ไปโปรเจกต์ Supabase บนคลาวด์                 | คุณเขียนเอง |

> แยกไฟล์เพราะถ้า `npm run dev` ชี้ไป production โดยไม่ตั้งใจ การทดสอบจะเขียนข้อมูลลงฐานข้อมูลจริง
>
> `.env` ที่ root ใช้เฉพาะค่า Google สำหรับ Supabase CLI — Next.js อ่านไฟล์นี้ด้วย แต่ `.env.local` มีลำดับความสำคัญสูงกว่า จึงไม่กระทบค่าที่แอปใช้

### เขียนไฟล์ `.env` ด้วยตัวเอง

agent ถูกห้ามอ่านและเขียนไฟล์ `.env` ทุกไฟล์ (กฎใน `AGENTS.md`) แก้ได้แค่ `.env.example` ไฟล์จริงจึงต้องสร้างและกรอกด้วยมือเสมอ

1. **คัดลอกตัวอย่างเป็นไฟล์จริง**

   ```powershell
   Copy-Item .env.example .env.local    # สำหรับรันบนเครื่อง
   Copy-Item .env.example .env.hosted   # สำหรับอ้างอิงค่า production
   ```

   ส่วน `.env` ที่ root สำหรับ Supabase CLI ไม่ต้องคัดลอกทั้งไฟล์ — สร้างใหม่แล้วใส่เฉพาะ `GOOGLE_CLIENT_ID` กับ `GOOGLE_CLIENT_SECRET` (ข้อ 5.1)

2. **เติมค่าเฉพาะบรรทัดที่ต้องใช้** — เปิดด้วย editor เช่น `code .env.local`
   - รูปแบบคือ `ชื่อ=ค่า` ห้ามมีช่องว่างรอบ `=` และไม่ต้องใส่เครื่องหมายคำพูด
   - บรรทัดที่ขึ้นต้นด้วย `#` เป็น comment ปล่อยไว้ได้
   - ไฟล์ไหนใช้ค่าไหนดูจากหัวข้อใน `.env.example` และตารางค่าทั้งหมดด้านบน
   - `.env.local` ใช้ค่าจาก `npx supabase status` (`API_URL`, `ANON_KEY`, `SERVICE_ROLE_KEY`) ส่วน LINE ใช้ค่า dummy อะไรก็ได้ตอนเทสต์บนเครื่อง
   - `.env` ที่ root ต้องมี `GOOGLE_CLIENT_ID` และ `GOOGLE_CLIENT_SECRET` เพราะ Supabase CLI แทนค่า `env()` ใน `config.toml` จากไฟล์นี้ตอน `supabase start` (ข้อ 5.1)

3. **บันทึกเป็น UTF-8 without BOM** — ถ้าแก้ด้วย PowerShell 5.1 ให้ระวัง BOM (กับดักข้อ 8) วิธีที่ปลอดภัยคือใช้ VS Code แล้วดูมุมขวาล่างให้เป็น `UTF-8`

4. **ตรวจว่าไม่หลุดเข้า git**

   ```powershell
   git status --short    # ต้องไม่เห็น .env.local หรือ .env.hosted
   ```

5. **ถ้าแอปฟ้องว่าค่าหาย** — error จะบอกชื่อตัวแปรที่ขาด บอก agent ได้แค่ว่าตัวแปรไหนขาด โดยไม่ต้องส่งค่าจริง agent จะชี้ไปยังข้อในเอกสารนี้ที่ทำให้ได้ค่านั้น

> ห้าม commit ไฟล์จริงทุกกรณี แม้จะเป็น repo ส่วนตัว — `service_role` และ `LINE_CHANNEL_SECRET` คือกุญแจที่ใช้แทนรหัสผ่านของระบบทั้งหมด

## กับดักที่เจอบ่อย

1. **`bash` ใน PATH เป็น WSL ที่ยังไม่ติดตั้ง** — ถ้าคำสั่ง bash พัง ให้ใช้ `C:\Program Files\Git\bin\bash.exe`
2. **LINE auto-reply ยังเปิดอยู่** — ระบบจะดูเหมือน "ส่งข้อความออก" ทั้งที่โค้ดส่งเฉพาะ reply ของคำสั่งผูกบัญชี เป็นข้อที่ทำให้ถ้อยคำหลุดการควบคุมมากที่สุด (ADR-0009)
3. **DB password หาย** — Supabase แสดงครั้งเดียว ต้อง reset ถ้าลืม
4. **redirect URI ไม่ตรงเป๊ะ** — ต่างกันแม้แต่ `localhost` กับ `127.0.0.1` ก็ล็อกอินไม่ได้
5. **ลืมเพิ่ม test user ใน Google** — อีเมลที่ไม่อยู่ในลิสต์จะล็อกอินไม่ได้ แม้จะสร้างบัญชีใน Supabase แล้ว
6. **Supabase Free pause หลังไม่มี activity 1 สัปดาห์** — ถ้าร้านหยุดยาว ต้องกด Resume ใน dashboard ก่อนใช้งาน
7. **พอร์ต 54321–54324 ชนกับ Supabase local ของโปรเจกต์อื่น** — ถ้า `supabase start` ฟ้อง `port is already allocated` ให้หา container ที่จองอยู่ด้วย `docker ps` แล้วหยุดด้วย `docker stop <id>` (ของโปรเจกต์อื่นจะกลับมาได้ด้วย `supabase start` ในโฟลเดอร์นั้น)
   - container ของ Supabase CLI ตั้ง restart policy เป็น `always` จึงกลับมารันเองทุกครั้งที่เปิด Docker Desktop ถ้าไม่อยากให้ชนซ้ำ ให้สั่ง `docker update --restart=no <ชื่อ container>` ของโปรเจกต์นั้นก่อน `docker stop` (ครั้งต่อไปที่รัน `supabase start` ในโปรเจกต์นั้น policy จะกลับเป็น `always` อีก)
8. **`.env` หรือ `.env.local` ที่มี BOM ทำให้ Supabase CLI อ่าน config ไม่ได้** — ถ้าเจอ `failed to parse environment file ... unexpected character` ให้บันทึกไฟล์เป็น UTF-8 **without BOM** (Windows PowerShell 5.1 `Set-Content -Encoding utf8` เติม BOM ให้)
9. **`Unsupported provider: provider is not enabled` ตอนล็อกอิน local** — `supabase/config.toml` ยังไม่เปิด `[auth.external.google]` หรือแก้แล้วแต่ยังไม่ได้ `npx supabase stop` แล้ว `npx supabase start` (ข้อ 5.1)
10. **Google local ขึ้น `invalid_client` หรือ `redirect_uri_mismatch`** — `GOOGLE_CLIENT_ID` / `GOOGLE_CLIENT_SECRET` ใน `.env` (root) ว่างหรือสลับกัน หรือ redirect URI ใน Google Cloud ไม่ตรงกับ `http://127.0.0.1:54321/auth/v1/callback` เป๊ะ ๆ
11. **`next dev` ฟ้อง React version ไม่ตรง หรือ `Cannot find module '@tailwindcss/postcss'` หลังติดตั้ง vinext** — เซิร์ฟเวอร์ dev ที่เปิดค้างไว้ก่อน `npm install` ยังจำ module graph เก่า (React 19.3.0 และยังไม่เห็น plugin ที่เพิ่งติดตั้ง) ให้หยุด process `next dev` ให้หมด ลบโฟลเดอร์ `.next` แล้วรัน `npm run dev` ใหม่ ตรวจว่า `node -e "console.log(require('react/package.json').version, require('react-dom/package.json').version)"` ได้เลขเดียวกัน
