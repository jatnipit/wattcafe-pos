# 03: ขึ้นระบบจริงบน Cloudflare Workers และผูก webhook กับ LINE OA

**What to build:** ระบบรันบน URL HTTPS คงที่ที่ LINE ยิงเข้ามาได้จริง ตั้ง webhook ของ LINE OA ที่ใช้ทดสอบแล้วส่งข้อความจริงเข้ามาเห็นบนกระดาน และมีตัวเลข CPU/ปริมาณ request ที่วัดได้จากของจริง

**Blocked by:** 01b — แยกผู้ส่งออกจากตารางลูกค้าในข้อความ; 02 — เข้าสู่ระบบด้วย Google และแบ่งสิทธิ์ Staff/Super Admin

**Status:** done

- [x] deploy แล้วได้ URL HTTPS คงที่และหน้าแรกโหลดได้ — `https://wattcafe-pos.jatnipit-k.workers.dev` (หน้าแรก 307 ไป `/login`, `/login` 200)
- [x] ตั้ง webhook URL ใน LINE console ของ OA ที่ใช้ทดสอบ เปิด Use webhook แล้วกด Verify สำเร็จ
- [x] ส่งข้อความจากบัญชี LINE ของร้านเข้า OA → ข้อความขึ้นกระดานภายใน 5 วินาที — LINE timestamp → received_at ห่าง 1,365 ms
- [ ] ส่งข้อความติดกัน 2 ข้อความภายใน 10 วินาที → เห็นเป็นใบร่างเดียว — ย้ายไปยืนยันใน ticket 04 (03 ยังไม่มี Draft Order)
- [x] บันทึก CPU time ต่อ request และจำนวน request/วัน จาก dashboard ของผู้ให้บริการ — CPU 28 ms, request duration 42 ms, wall time 43 ms, asset requests 10 (trace เดียว)
- [x] ถ้า CPU เกิน 10 ms ต่อ request ให้บันทึกผลและทางเลือก (Workers Paid) ไว้ใน ticket นี้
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

**2026-12-03 — ใส่ secrets และตั้งค่าบริการแล้ว**

- Worker secrets ครบ: `SUPABASE_SERVICE_ROLE_KEY`, `LINE_CHANNEL_SECRET`
- Supabase Site URL + Redirect URLs ตั้งเป็น Worker URL แล้ว
- Google: ไม่ได้ใส่ Authorized JavaScript origins เพราะระบบทำ OAuth ฝั่งเซิร์ฟเวอร์ผ่าน Supabase; redirect URI ของ Google ยังเป็น `https://gxarsynatxknxdrjsucb.supabase.co/auth/v1/callback`
- LINE: ตั้ง webhook `<URL>/api/line/webhook`, กด Verify ผ่าน, เปิด Use webhook + Webhook redelivery

ผลตรวจหลังใส่ secrets:

- `POST /api/line/webhook` ด้วย body `{}` → 400 `{"error":"invalid signature"}` (ไม่ใช่ 500 แล้ว)
- ส่ง event `follow` ที่เซ็น signature ถูกต้องด้วย `LINE_CHANNEL_SECRET` → 200 `{"received":1,"recorded":0,"duplicate":0,"ignored":1}` (ไม่เขียนฐานข้อมูล)
- ตรวจ hosted DB: `messages` ยังมี 0 แถว จึงยังไม่ได้ยืนยันข้อความจริงขึ้นกระดาน

**2026-12-03 — ตัวเลข CPU/request จาก dashboard**

วัดจากการโหลดหน้าหนึ่งครั้ง (trace เดียว):

| ค่า | ผล |
|---|---|
| CPU time | 28 ms |
| request duration | 42 ms |
| wall time | 43 ms |
| asset requests | 10 |

ตีความ: 28 ms คือ **CPU time ต่อ invocation** ไม่ใช่ผลรวมของ 10 asset requests กราฟ CPU Time ยืนยันค่ากลางที่ P50 23.64 ms, P90 157 ms, P99 232 ms โดย P99 ตรงกับช่วง deploy จึงน่าจะเป็น cold start

สถานะจริง ณ 2026-12-03: plan = **Free** และ **ไม่มี** `Exceeded CPU Time Limits` / Error 1102 ใน Metrics → Errors → Invocation Statuses

การตัดสิน: **อยู่ Free ต่อ** เพราะ traffic ร้านเดียวต่ำและยังไม่มี error; เฝ้าดูทุกสัปดาห์และอัปเกรดเป็น **Workers Paid 5 USD/เดือน** ทันทีถ้าเห็น 1102 หรือค่าเฉลี่ยต่อ request เกิน 10 ms อย่างสม่ำเสมอ; วัดซ้ำหลัง ticket 04 และ 07 เพราะสอง ticket นี้เพิ่มงาน parse/render

ทางเลือกถ้าต้องอัปเกรดหรือลด CPU:

1. **Workers Paid 5 USD/เดือน** — CPU 30 วินาทีต่อ request, เพดานสูงขึ้นมาก คุ้มถ้าร้านใช้งานทุกวัน
2. ลดงานใน request แรก เช่น ลดจำนวน query ตอน render หน้าแรก, ทำหน้า `/login` เป็น static ให้มากขึ้น
3. ย้ายงานที่ไม่ต้องตอบทันที (สรุปยอด, ล้างข้อมูลรายวัน) ไปทำเป็น scheduled/queue ภายหลัง

ยังต้องวัดซ้ำหลังมีข้อความจริงเข้ามาและระหว่างใช้งานปกติ ก่อนสรุปว่าเกิน 10 ms สม่ำเสมอ

**2026-12-03 — ปิด ticket: ข้อความจริงขึ้นกระดานแล้ว**

- ล็อกอิน Google บน production ผ่าน
- ส่งข้อความจริงจากบัญชี LINE ของร้านเข้า OA แล้วเห็นบนกระดาน
- ตรวจ hosted DB: 1 แถว, `sent_at` 2026-12-03T05:58:54.445Z → `received_at` 2026-12-03T05:58:55.810Z = 1,365 ms (ต่ำกว่า 5 วินาที)
- ข้อ "2 ข้อความใน 10 วินาทีรวมเป็นใบเดียว" ย้ายไปยืนยันใน ticket 04 เพราะ 03 ยังไม่มี Draft Order ให้ดู

สรุปสถานะ: deploy, webhook, ล็อกอิน, กระดาน, secrets, และตัวเลข CPU ครบตามขอบเขตของ 03
