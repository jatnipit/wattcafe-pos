# 01b: แยกผู้ส่งออกจากตารางลูกค้าในข้อความ

**What to build:** ข้อความที่ส่งเข้ามาเก็บ LINE id ของผู้ส่งไว้บนแถวข้อความเอง ไม่สร้างหรืออัปเดตแถวลูกค้า และไม่เรียก LINE เพื่อดึงโปรไฟล์ ทำให้รุ่นแรกไม่ต้องมีตัวตนลูกค้าและไม่มีการเรียก LINE ขาออกเลย

**Blocked by:** 01 — วางฐานระบบและพาข้อความ LINE ขึ้นกระดาน

**Status:** done

- [x] `messages` มี `sender_line_user_id` (not null) และ `customer_id` เป็น null ได้ ผูกกับ `customers` แบบ optional
- [x] ส่งข้อความเข้ามา → `messages` มี `sender_line_user_id` ของผู้ส่ง และไม่มีแถวใหม่ใน `customers`
- [x] `record_incoming_message` ไม่รับ `display_name` และไม่ upsert ลูกค้าอีก
- [x] webhook ทำงานได้โดยไม่ต้องมี channel access token (ไม่มี LINE call ขาออก)
- [x] เทสต์เดิม 8 เคสยังผ่านหลังแก้ และมีเทสต์ใหม่ยืนยันว่า `customers` ยังว่าง
- [x] `npm run db:reset` สร้าง schema ใหม่ได้จาก migration ที่แก้แล้ว ไม่ต้องมี migration ซ่อมย้อนหลัง

## Comments

**2026-11-26 — เสร็จแล้ว**

- `npm test` ผ่าน 9/9 (Supabase local + migration + seed + Vitest)
- schema: `messages.sender_line_user_id` เป็น not null, `messages.customer_id` เป็น null ได้และ `on delete set null`; `customers.line_user_id` ผ่อนเป็น null ได้เพื่อให้ลูกค้าในอนาคตที่ร้านสร้างเองไม่มีบัญชี LINE ก็อยู่ได้
- ลบ `src/line/profile.ts` ทั้งไฟล์ และ route ไม่เรียก `requireEnv("LINE_CHANNEL_ACCESS_TOKEN")` แล้ว จึงไม่มีทางเรียก LINE ขาออกโดยไม่ตั้งใจ
- เทสต์ใหม่ 2 เคส: ผู้ส่งคนเดิมส่ง 2 ข้อความแล้ว `customers` ยังเป็น 0 แถว, และเรียก route จริงโดยไม่มี channel access token แล้วได้ 200
- ตรวจหน้าเว็บจริงแล้ว: seed 3 ข้อความขึ้นกระดานพร้อมป้าย "ผู้ส่ง" และไม่มีชื่อผู้ใช้แบบเดิม
- กับดักที่เจอระหว่างทำ: Supabase CLI 2.122 ไม่ส่ง `API_URL` ใน `status -o env` อีกต่อไป และการเขียน `process.env.X = undefined` จะกลายเป็นสตริง `"undefined"` ซึ่ง truthy ทำให้ผ่านการตรวจค่า; แก้ `tests/support/env.ts` ให้อนุมาน URL จาก origin ของ `STORAGE_S3_URL` และไม่เขียนค่า undefined ลง env
- กับดักที่สอง: สแตก Supabase ของโปรเจกต์อื่น (`e-contract`) ถูก Docker Desktop สตาร์ทกลับมาและยึดพอร์ต 54321 ทำให้เทสต์ได้ `PGRST002` จากฐานข้อมูลผิดโปรเจกต์; แก้ด้วยการหยุด container ของ `e-contract` แล้ว `supabase stop`/`start` ใหม่ ถ้าเจอ `PGRST002` อีกให้ตรวจเจ้าของพอร์ตก่อนสงสัยโค้ด

**2026-11-23 — เกิดจาก ADR-0006**

ticket 01 ถูกสร้างตอนที่ยังถือว่าลูกค้าเป็นผู้ส่งข้อความเข้า OA ของร้าน ตาราง `customers` จึงผูก `line_user_id` แบบ unique และ webhook upsert ลูกค้าทุกครั้ง ในทิศทางใหม่ผู้ส่งคือบัญชี LINE ของร้านเอง ถ้าเก็บ id ไว้ใน `customers` ต่อไป ข้อมูลลูกค้าจริงในอนาคตจะปนกับ id ของพนักงาน

ทางแก้คือย้าย id ผู้ส่งมาอยู่บน `messages` ตรง ๆ และกัน `customer_id` ไว้เป็น null สำหรับอนาคต ไม่ต้องมีข้อมูลลูกค้าจริงในรุ่นแรก และไม่ต้องดึงโปรไฟล์จาก LINE (ซึ่งเป็น call ขาออกที่ ADR-0002 ห้ามไว้)
