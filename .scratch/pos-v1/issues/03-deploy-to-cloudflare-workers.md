# 03: ขึ้นระบบจริงบน Cloudflare Workers และผูก webhook กับ LINE OA

**What to build:** ระบบรันบน URL HTTPS คงที่ที่ LINE ยิงเข้ามาได้จริง ตั้ง webhook ของ LINE OA ที่ใช้ทดสอบแล้วส่งข้อความจริงเข้ามาเห็นบนกระดาน และมีตัวเลข CPU/ปริมาณ request ที่วัดได้จากของจริง

**Blocked by:** 01b — แยกผู้ส่งออกจากตารางลูกค้าในข้อความ; 02 — เข้าสู่ระบบด้วย Google และแบ่งสิทธิ์ Staff/Super Admin

**Status:** in-progress

- [x] deploy แล้วได้ URL HTTPS คงที่และหน้าแรกโหลดได้ — `https://wattcafe-pos.jatnipit-k.workers.dev` (หน้าแรก 307 ไป `/login`, `/login` 200)
- [ ] ตั้ง webhook URL ใน LINE console ของ OA ที่ใช้ทดสอบ เปิด Use webhook แล้วกด Verify สำเร็จ
- [ ] ส่งข้อความจากบัญชี LINE ของร้านเข้า OA → ข้อความขึ้นกระดานภายใน 5 วินาที
- [ ] ส่งข้อความติดกัน 2 ข้อความภายใน 10 วินาที → เห็นเป็นใบร่างเดียว (รอฟีเจอร์ ticket 04)
- [ ] บันทึก CPU time ต่อ request และจำนวน request/วัน จาก dashboard ของผู้ให้บริการ
- [ ] ถ้า CPU เกิน 10 ms ต่อ request ให้บันทึกผลและทางเลือก (Workers Paid) ไว้ใน ticket นี้
- [x] หน้าเว็บเข้าได้เฉพาะผู้ที่ล็อกอินแล้ว — `/` และ `/admin` ตอบ 307 ไป `/login`, `/api/admin/users` ตอบ 401
- [x] ตรวจ bundle แล้วไม่มี secret ฝั่ง client และไม่มี channel access token ฝังอยู่ใน Worker

## Comments

**2026-11-23 — webhook คือทางเข้าหลัก ไม่ใช่ของอนาคต**

ADR-0006 เปลี่ยนทางเข้าเป็น "ร้านส่งต่อข้อความเข้า OA ของร้านเอง" ดังนั้นการตั้ง webhook จึงเป็นเงื่อนไขจำเป็นของ v1 ไม่ใช่ครึ่งหลังที่ข้ามได้ ถ้าไม่ตั้ง ร้านใช้ระบบจริงไม่ได้เลยเพราะออเดอร์ทั้งหมดมาจากการ forward

ใช้ OA ที่มีอยู่สำหรับทดสอบก่อน ยังไม่ต้องย้ายไป OA ตัวจริงของร้าน การทดสอบใช้บัญชี LINE ของร้านเองเป็นผู้ส่ง ซึ่งตรงกับรูปแบบการใช้งานจริง

**2026-12-03 — deploy ด้วย vinext ขึ้น Workers แล้ว**

เครื่องมือ: `vinext` (Vite + `@cloudflare/vite-plugin`) ไม่ใช่ OpenNext เพราะ repo นี้ใช้ Next.js 16 และ vinext ผ่าน compatibility check 6/6 imports

ไฟล์ที่เพิ่ม/แก้:

- `vite.config.ts` — vinext + Cloudflare plugin + `kvDataAdapter()` (ดูเหตุผลด้านล่าง)
- `wrangler.jsonc` — Worker name `wattcafe-pos`, `nodejs_compat`, observability, KV binding `VINEXT_KV_CACHE`
- `postcss.config.mjs` — ให้ vinext build Tailwind 4 ได้
- `src/env.ts` — อ่าน `NEXT_PUBLIC_*` แบบ static lookup เพราะ bundler inline เฉพาะ `process.env.NEXT_PUBLIC_X`
- `eslint.config.mjs` — ignore `dist/**`, `.vinext/**`, `.wrangler/**`, `supabase/.temp/**`
- `package.json` — script `build:vinext`, `build:vinext:hosted`, `start:vinext`, `deploy:vinext`

CSS/Tailwind: `next.config.ts` ใช้ `@tailwindcss/turbopack` ซึ่งมีเฉพาะ Next build จึงเพิ่ม `postcss.config.mjs` ให้ vinext ใช้ `@tailwindcss/postcss` แทน

KV cache: vinext บังคับให้มี persistent cache เมื่อพบ ISR/static pages (มี `/login`, `/unauthorized`) จึงใช้ KV data adapter ตัวเล็กสุด แทนการเปิด CDN cache (ปิดด้วย `--cdn-cache=none --data-cache=none` ตอน init เพราะหน้าระบบต้องไม่ถูก cache)

Hosted build: `npm run deploy:vinext` รัน `node --env-file-if-exists=.env.hosted node_modules/vite/bin/vite.js build` แล้ว deploy ด้วย `--skip-build` เพราะ shell env ชนะ `.env.local` และ `--mode` ไม่ override ไฟล์ `.env.local` ผลคือ bundle ที่ deploy ชี้ไป hosted Supabase ไม่ใช่ local

Supabase hosted:

- link project `gxarsynatxknxdrjsucb` แล้ว `db push --linked --include-all` สำเร็จ 2 migrations (`20261030120000_init.sql`, `20261202090000_users_and_roles.sql`)
- สร้าง Super Admin `jatnipit.k@gmail.com` ด้วย `scripts/grant-super-admin.mjs`

ผลตรวจบน production:

- `/` → 307 `/login?next=%2F`
- `/admin` → 307 `/login?next=%2Fadmin`
- `/login` → 200 `text/html`
- `/unauthorized` → 200
- `/api/admin/users` → 401 `{"error":{"code":"unauthenticated","message":"ต้องเข้าสู่ระบบก่อน"}}`
- `/auth/login` → 307 ไป `https://gxarsynatxknxdrjsucb.supabase.co/auth/v1/authorize?...redirect_to=https%3A%2F%2Fwattcafe-pos.jatnipit-k.workers.dev%2Fauth%2Fcallback...`
- client bundle `dist/client`: 0 hit สำหรับ `SUPABASE_SERVICE_ROLE_KEY`, `LINE_CHANNEL_SECRET`, `service_role`, `LINE_CHANNEL_ACCESS_TOKEN`
- server bundle มีเพียงชื่อตัวแปร (อ่าน `process.env`) ไม่มีค่าจริง

ที่ยังค้าง (ต้องทำด้วยมือ):

- ใส่ Worker secrets: `npx wrangler secret put SUPABASE_SERVICE_ROLE_KEY` และ `npx wrangler secret put LINE_CHANNEL_SECRET` (ตอนตรวจยังได้ `[]` จาก `wrangler secret list`)
- ตั้ง Supabase Site URL + Redirect URLs และ Google Authorized JavaScript origins เป็น Worker URL
- ตั้ง LINE webhook `<URL>/api/line/webhook`, เปิด Use webhook + Webhook redelivery, กด Verify
- ส่งข้อความจริง, วัด CPU/request จาก dashboard แล้วบันทึกใน comment ถัดไป

ขณะที่ยังไม่มี secrets: `/api/line/webhook` ตอบ 500 `{"error":"not configured"}` ซึ่งคาดไว้ (route สร้าง handler ไม่ได้เพราะไม่มี `LINE_CHANNEL_SECRET`)
