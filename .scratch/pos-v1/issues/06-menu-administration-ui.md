# 06: จัดการเมนู กลุ่มตัวเลือก และคำเรียกจากหน้าจอ

**What to build:** Super Admin เพิ่มและแก้เมนู กลุ่มตัวเลือก ค่าตัวเลือก และคำเรียกได้เองจากหน้าจอ แล้วการจับคำครั้งถัดไปใช้ข้อมูลใหม่ทันทีโดยไม่ต้อง deploy

**Blocked by:** 04 — จับคำที่ตั้งราคาและสร้าง Draft Order พร้อมยอดเงิน

**Status:** done

- [x] เพิ่มเมนู กลุ่มตัวเลือก ค่าตัวเลือก และคำเรียกจากหน้าจอ แล้วข้อความถัดไปจับได้ทันที
- [x] คำเรียกที่ซ้ำ (แม้ต่างช่องว่างหรือตัวพิมพ์) ถูกปฏิเสธ
- [x] ลบเมนูที่มีออเดอร์อ้างอิงแล้ว ประวัติยังแสดงชื่อเมนูเดิม
- [x] Staff เรียก endpoint เหล่านี้ได้ 403
- [x] ปิดเมนูแล้วไม่ถูกจับในข้อความใหม่ แต่ออเดอร์เก่าไม่เปลี่ยน
- [x] กำหนดได้ว่ากลุ่มตัวเลือกบังคับเลือกหรือไม่ และเลือกได้กี่ค่าต่ำสุด–สูงสุด

## Comments

**2026-12-04 — เพิ่ม API สำหรับเพิ่มเมนูหลายรายการ (ยังไม่มีหน้าจอ)**

- `POST /api/menus` สำหรับ Super Admin รับ `{ "menus": [...] }` หรือ array ตรง ๆ สูงสุด 100 เมนูต่อคำขอ
- แต่ละเมนูมี `{ name, basePrice?, isAvailable? }`; `basePrice` เป็นจำนวนเต็มหน่วยสตางค์ (ไม่ใส่ = 0) และ `isAvailable` ไม่ใส่ = เปิดขาย
- ฟังก์ชัน `create_menus_with_terms` เขียน `menus` และ `priced_terms` ในทรานแซกชันเดียว เมนูใหม่จึงถูกจับคำใน webhook ครั้งถัดไปทันที และถ้าคำใดซ้ำทั้งชุดจะ rollback
- ชื่อที่ normalize แล้วซ้ำกับ priced term เดิม (ของเมนูหรือค่าตัวเลือก) ตอบ `409 duplicate_term`; ชื่อที่ normalize แล้วว่างหรือข้อมูลผิดรูปตอบ `422 invalid_menu`
- เทสต์ `tests/menus-api.test.ts` ครอบสิทธิ์ 401/403, ชื่อคาบเกี่ยวกัน (`ชา`, `ชาไทย`, `ชาเขียว`, `โกโก้`, `โกโก้ปั่น`) ว่า matcher เลือกคำยาวสุด, คำซ้ำ และการไม่เขียนข้อมูลบางส่วน

ยังเหลือ: หน้าจอจัดการ, แก้/ลบเมนู, กลุ่มตัวเลือก, และคำเรียกเพิ่มเติม

**2026-12-04 — เพิ่มเครื่องมือจำลอง LINE webhook สำหรับเทส local**

- `scripts/dev/line-sim.mjs` + `npm run dev:line-sim`: สร้าง payload แบบ LINE, เซ็น HMAC ด้วย `LINE_CHANNEL_SECRET`, POST เข้า `localhost:3000/api/line/webhook` จริง
- seed เมนูชื่อคาบเกี่ยวผ่าน `create_menus_with_terms` ตัวเดียวกับ API แล้วตรวจว่า matcher เลือกคำยาวสุด (`ทดสอบโกโก้ปั่น` ไม่ถูกแยกเป็น `ทดสอบโกโก้` + `ปั่น`)
- รองรับ `--seed` ชื่อเมนูจริง, `--text` ข้อความเอง, `--group` ทดสอบหน้าต่าง 10 วินาที, `--cleanup`/`--cleanup-only`
- กันการเขียน production ด้วยการบังคับให้ Supabase URL และ dev URL เป็น local เว้นแต่ใส่ `--allow-remote`
- เอกสารวิธีใช้และทางเลือก tunnel สำหรับ LINE จริงอยู่ที่ `docs/local-line-simulation.md`

**2026-12-05 — หน้าจอจัดการเมนูครบวงจร**

- migration `20261204150000_menu_admin.sql`
  - `update_menu_with_term`, `update_option_value_with_term`: เปลี่ยนชื่อพร้อมย้าย priced term ของชื่อเดิมในทรานแซกชันเดียว คำที่ normalize แล้วชนกับข้อมูลอื่นคืน `duplicate_term`
  - `create_option_value_with_term`: เพิ่มค่าตัวเลือกพร้อม term ของชื่อ
  - `option_groups_required_min_check`: กลุ่มที่บังคับเลือกต้องมี `min_select >= 1` แม้เขียนตรงเข้าฐานข้อมูล
- service `src/menus/admin.ts` — list + CRUD เมนู กลุ่ม ค่า คำเรียก และการผูก/เลิกผูกกลุ่ม; เงินเป็นสตางค์; map error เป็น 404/409/422
- API (Super Admin เท่านั้น; Staff/ผู้ไม่ล็อกอินได้ 403/401)
  - `GET /api/menus`, `PATCH/DELETE /api/menus/:id`
  - `POST/DELETE /api/menus/:id/option-groups` และ `.../option-groups/:groupId`
  - `GET/POST /api/option-groups`, `PATCH/DELETE /api/option-groups/:id`
  - `POST /api/option-values`, `PATCH/DELETE /api/option-values/:id`
  - `POST /api/priced-terms`, `DELETE /api/priced-terms/:id`
- UI `app/admin/menus` — เพิ่ม/แก้/ลบเมนู (ชื่อ ราคา เปิด–ปิด), จัดการกลุ่ม (บังคับเลือก + min/max), ค่าตัวเลือกและราคาบวก, คำเรียกของทั้งเมนูและค่าตัวเลือก, ผูกกลุ่มกับเมนู; เพิ่มลิงก์จากกระดานและหน้าจัดการบัญชี
- การลบเป็น hard delete แต่ประวัติปลอดภัยเพราะ `order_items.name` เป็นสำเนาและ `menu_id` เป็น `on delete set null`
- เทสต์ `tests/menu-admin-api.test.ts` 21 เคส: สิทธิ์ 401/403 ทุก endpoint, จับคำทันที, คำซ้ำ, เปลี่ยนชื่อพร้อมย้าย term, ปิด/ลบเมนู, บังคับเลือก min/max, ผูก–เลิกผูกกลุ่ม, validation/404
- ตรวจ HTTP จริงกับ dev server: สร้างเมนู/กลุ่ม/ค่า/คำเรียก → webhook ข้อความถัดไปจับได้ → ปิดเมนูแล้วไม่จับแต่ใบเก่าไม่เปลี่ยน → เปลี่ยนชื่อแล้ว term ย้าย → ลบเมนูแล้วประวัติยังมีชื่อเดิม → Staff ได้ 403
- `npm test` 322 passed · `npm run typecheck` · `npm run lint` · `npm run build` ผ่าน
