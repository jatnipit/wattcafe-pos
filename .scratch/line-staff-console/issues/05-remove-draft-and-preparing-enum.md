# 05: Contract: ถอด Draft/Preparing ออกจาก enum และโค้ดที่ตายแล้ว

**What to build:** หลังไม่มีโค้ดเขียนหรืออ่านสถานะ Draft/Preparing แล้ว ให้จัดระเบียบฐานข้อมูลให้เหลือเฉพาะ Received, Delivering, Delivered, Cancelled และลบ RPC คำศัพท์ และเทสต์ที่ตายแล้ว โดย migrate ใบเก่าให้เป็น Received ได้โดยไม่ทำให้ข้อมูลหาย งานนี้คือขั้น contract ของ expand–contract เพื่อให้ CI เขียวตลอด

**Blocked by:** 02 — ข้อความสร้างออเดอร์ Received ทันที, 03 — วงจรออเดอร์ใหม่, 04 — แก้ไข/ลบเข้า Trash/กู้คืน

**Status:** done

- [x] migration ทำงานบนสำเนา DB ที่มีใบ draft/preparing อยู่ และใบเหล่านั้นกลายเป็น Received
- [x] enum ของสถานะเหลือ 4 ค่า และไม่มีฟังก์ชัน/โค้ด/เทสต์อ้างถึง draft/preparing
- [x] `grep` ทั้ง repo ไม่เหลือการอ้างถึง draft/preparing ในฐานะสถานะ (ยกเว้นบันทึกประวัติ ADR และ ticket เก่า)
- [x] กระดาน รายงาน Trash และเทสต์ทั้งหมดผ่านหลัง rebuild
- [x] GLOSSARY/spec/ADR ไม่มีนิยาม Draft หรือ Preparing ที่ยังใช้งาน

## Comments

- เพิ่ม migration `20261209150000_order_status_contract.sql`: rename enum เดิมเป็น `order_status_old`, สร้าง enum ใหม่สี่ค่า, แปลง `orders.status` และ `order_status_history.from_status/to_status` โดยแมป `draft`/`preparing` เป็น `received`, เปลี่ยน default เป็น `received`, drop `confirm_draft_order` และสร้าง RPC ที่ยังใช้อยู่ใหม่ให้ไม่รู้จักสถานะที่ถูกถอด
- ทดสอบบน DB ที่มีใบ `draft` และ `preparing` จริงก่อน `supabase migration up --local`: ใบทั้งสองกลายเป็น `received`, enum เหลือ 4 ค่า, ประวัติถูกแมปเป็น `received → received` ไม่มีแถวหาย
- ถอดโค้ดตาย: route `/api/orders/:id/confirm`, `confirmDraftOrder`, `OrderNotDraftError`, `OrderNotPayableError`, หมวด `draftCount` และ `draftOrders`, ตัวกรอง `status = draft` ในกระดาน/รายงาน/รอบล้าง
- อัปเดตเทสต์ที่ใช้ fixture เป็น draft/preparing ให้ใช้ `received` หรือใบยังไม่ชำระแทน และลบเทสต์ของ flow ยืนยันที่ตายแล้ว
- อัปเดต `GLOSSARY.md`, `docs/srs.md`, `.scratch/pos-v1/spec.md` และ `docs/local-line-simulation.md` ให้ไม่มีนิยามหรือ flow ของ Draft/Preparing ที่ยังใช้งาน
- ผลตรวจ: `npm test` ผ่าน 341 tests, `npm run typecheck`, `npm run lint` (0 errors) และ `npm run build` ผ่าน
