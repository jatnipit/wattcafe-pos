# 02: เข้าสู่ระบบด้วย Google และแบ่งสิทธิ์ Staff/Super Admin

**What to build:** คนของร้านเข้าสู่ระบบด้วยบัญชี Google และเห็นเฉพาะสิ่งที่บทบาทอนุญาต คนนอกที่ล็อกอินสำเร็จแต่ไม่มีบัญชีในระบบถูกปฏิเสธตั้งแต่ประตูหน้า และการออกจากระบบทำให้ session เดิมใช้ไม่ได้

**Blocked by:** 01 — วางฐานระบบและพาข้อความ LINE ขึ้นกระดาน

**Status:** done

- [x] ผู้ใช้ที่ไม่มีใน allowlist ล็อกอิน Google สำเร็จแต่เห็นหน้า "ไม่ได้รับอนุญาต" และเรียก API ใด ๆ ไม่ได้
- [x] Staff เห็นกระดานออเดอร์ แต่เรียก endpoint จัดการเมนูได้ 403
- [x] Super Admin เข้าได้ทั้งกระดานและหน้าจัดการ
- [x] เรียก API ที่ต้องสิทธิ์โดยไม่มี session → 401
- [x] ออกจากระบบแล้ว refresh token เดิมใช้ไม่ได้
- [x] บทบาทอ่านจากฐานข้อมูลทุกครั้ง ไม่เชื่อ claim ที่อยู่ใน token

## Comments

**2026-12-02 — เสร็จแล้ว**

สิ่งที่ลงมือ:

- migration `20261202090000_users_and_roles.sql`: enum `user_role`/`user_status`, ตาราง `users` (ไม่มี FK ไป `auth.users`), `claim_app_user()`, `current_app_user_active()`, policy อ่าน `messages` สำหรับบัญชีที่ active
- `claim_app_user()` เรียกด้วย JWT ของผู้ใช้เอง: PostgREST ตรวจลายเซ็นก่อน แล้วฟังก์ชันผูก `supabase_user_id` ด้วยอีเมลครั้งแรกและคืน role/status ปัจจุบัน การระงับบัญชีจึงมีผลทันทีโดยไม่ต้องรอ token หมดอายุ
- `proxy.ts` refresh cookie และเด้งไป `/login` แบบ optimistic (ไม่แตะ `/api/*` เพราะ route handler ตอบ 401 เอง)
- `/auth/login`, `/auth/callback`, `/auth/logout` (global sign-out), `/login`, `/unauthorized`, `/admin` + `/api/admin/users` (GET/POST/PATCH)
- `scripts/grant-super-admin.mjs` (`npm run auth:grant-super-admin`) สำหรับสร้าง/กู้คืน Super Admin ด้วย service key — ใช้ได้ทั้งครั้งแรกและหลัง restore

ตรวจแล้ว:

- `npm test` ผ่าน 32/32 (20 เคสของ ticket นี้ + proxy + webhook เดิม) บน Supabase local จริง
- `npm run typecheck`, `npm run lint`, `npm run build` ผ่าน; build แสดง `/` และ `/admin` เป็น Partial Prerender
- ยิงจริงผ่าน HTTP: `/` และ `/admin` → 307 ไป `/login?next=...`, `/api/admin/users` → 401 พร้อม `{ error: { code: "unauthenticated" } }`, `/auth/login` → 307 ไป Supabase authorize ด้วย PKCE
- logout เพิกถอน refresh token จริง: เทสต์เอา refresh token เดิมไปแลกใหม่หลัง logout แล้วถูกปฏิเสธ

สิ่งที่เจอระหว่างทำ:

- ฟังก์ชันที่คืน composite เดี่ยว (`returns public.users`) ให้หนึ่งแถวที่ทุกคอลัมน์เป็น null เมื่อไม่มีบัญชี ไม่ใช่ศูนย์แถว — ทำให้คนนอกถูกมองเป็น viewer ว่าง เปลี่ยนเป็น `returns setof public.users` แล้วคืนศูนย์แถว
- ปิด `[auth.email] enable_signup` ทำให้ GoTrue ตอบ `Email logins are disabled` ทั้งที่ยังต้องการล็อกอินด้วยรหัสผ่านสำหรับเทสต์ ที่ถูกคือปิดที่ `[auth] enable_signup` อย่างเดียว
- เทสต์สองไฟล์รันขนานแล้ว truncate ตารางเดียวกันทำให้ผลเพี้ยน ตั้ง `fileParallelism: false` ใน `vitest.config.mts`
- `createAdminClient().auth.admin.createUser` สร้างบัญชีได้แม้ปิด signup (เป็นทางเดียวกับที่หน้าจอ Super Admin ใช้)
- `createServerClient` ของ `@supabase/ssr` ตั้ง `autoRefreshToken: false` และ `getSession()` ไม่ refresh ให้เอง ถ้าไม่สั่ง `refreshSession()` ใน `proxy.ts` เมื่อ token เหลืออายุ ≤ 60 วินาที ผู้ใช้จะหลุดทุกชั่วโมง — เพิ่มแล้วและมีเทสต์คุม (สร้าง session ที่ใกล้หมดอายุแล้วตรวจว่า cookie ใหม่จาก response ใช้ต่อได้จริง)
- endpoint จัดการเมนูยังไม่มีจนถึง ticket 06 แต่ Staff ที่เรียก endpoint ของ Super Admin (`/api/admin/users`) ได้ 403 แล้วผ่าน guard ตัวเดียวกัน (`requireApiSuperAdmin`)

**2026-12-02 — แก้ local Google login**

- เพิ่ม `[auth.external.google]` ใน `supabase/config.toml`: `enabled = true`, `client_id`/`secret` อ่านจาก `env()`, `redirect_uri = "http://127.0.0.1:54321/auth/v1/callback"`, `skip_nonce_check = true`
- Supabase CLI แทนค่า `env()` จาก `.env` ที่ root เท่านั้น ไม่ได้อ่าน `.env.local` — ถ้าไม่พบตัวแปร CLI จะส่งข้อความ `env(GOOGLE_CLIENT_ID)` ไปให้ GoTrue ตรง ๆ แล้ว Google จะตอบ `invalid_client`
- อัปเดต `.env.example` และ `docs/setup-checklist.md` (หัวข้อ 5.1 + กับดัก 9-10) ให้สร้าง `.env` ที่ root สำหรับสองค่านี้

**2026-12-03 — แก้ `Date.now()` ตอน prerender `/admin`**

- Supabase auth client อ่าน `Date.now()` เพื่อตรวจอายุ token ระหว่าง prerender จึงขึ้น `blocking-prerender-current-time`
- เพิ่ม `await connection()` ที่ต้น `AdminContent` (แบบเดียวกับ board ที่ `/`) เพื่อ defer ทั้งก้อนไป request time
- `npm run build` ผ่าน; `/admin` ยังเป็น Partial Prerender (static shell + dynamic content)

