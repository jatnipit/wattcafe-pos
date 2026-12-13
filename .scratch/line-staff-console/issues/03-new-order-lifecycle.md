# 03: วงจรออเดอร์ใหม่ Received → Delivering → Delivered

**What to build:** ร้านไล่ออเดอร์จาก Received ไป Delivering แล้ว Delivered ได้บนกระดาน ยกเลิกได้ตามสิทธิ์ ทุกการเปลี่ยนสถานะมีร่องรอยว่าใครทำเมื่อไร ไม่มีสถานะ Preparing และรายงาน/Trash ไม่มีแนวคิด draft หลงเหลือ

**Blocked by:** 02 — ข้อความสร้างออเดอร์ Received ทันที

**Status:** done

- [x] Received → Delivering → Delivered ทำงานตามลำดับ ข้ามหรือย้อนได้ 409
- [x] ไม่มี Preparing ใน UI, API หรือ transition
- [x] Staff ยกเลิกได้ถึง Received ที่ Delivering ต้องเป็น Super Admin และเหตุผลยังบันทึกได้ (ช่องทาง LINE จะเติมให้อัตโนมัติในภายหลัง)
- [x] ทุก transition เขียน history (จาก/ไป/ผู้ทำ/เวลา)
- [x] Delivered และ Cancelled เปลี่ยนสถานะต่อไม่ได้
- [x] รายงานรายวันและ Trash ไม่มี special case ของ draft/preparing ที่ทำให้ยอดหรือรายการผิด
- [x] เทสต์ lifecycle/report/trash ผ่าน

## Comments

2026-12-09 — เพิ่ม migration `20261209100000_order_lifecycle_without_preparing.sql` เขียน `transition_order_status` ใหม่ให้เดินได้เฉพาะ `received → delivering → delivered` และยกเลิกจาก `received` (Staff, เหตุผลไม่บังคับ) หรือ `delivering` (Super Admin, เหตุผลบังคับ) สถานะ `delivered`/`cancelled` เป็นปลายทาง ทุก transition ที่สำเร็จเขียน `order_status_history` ครบจาก/ไป/ผู้ทำ/เวลา/เหตุผล

ฝั่งแอป: `TRANSITION_STATUSES` ของ API รับเฉพาะ `received`, `delivering`, `delivered`, `cancelled`; ส่ง `preparing` ได้ 422 และย้อนสถานะได้ 409 ปุ่มบนหน้า Order เปลี่ยนเป็น “พร้อมส่ง” และ “ส่งสำเร็จ” ไม่มี Preparing ใน label/badge/ตัวกรองรายงาน และนำ label สถานะบนกระดานไปใช้ `orderStatusLabels` ตัวเดียวกับหน้าอื่น

คง enum `draft`/`preparing` และข้อมูลเก่าไว้ตามแผนของ ticket 05 รวมถึง special case ของ `draft` ในรายงาน/Trash ที่ ticket 04–05 จะเก็บกวาด โดย ticket นี้เอา Preparing ออกจากสัญญาและ UI แล้ว ไม่ได้ลบข้อมูลหรือ preempt งานสองใบนั้น

2026-12-13 — ประโยค "ช่องทาง LINE จะเติมให้อัตโนมัติในภายหลัง" ถูกยกเลิกแล้ว: ticket 11 (ยกเลิกจาก LINE) เป็น `wontfix` ร้านยกเลิกออเดอร์ผ่านเว็บเท่านั้น สิทธิ์และ history ตาม ticket นี้ยังเป็นสัญญาหลักของฝั่งเว็บ/API

ตรวจแล้ว: `npm test` 348 passed (12 ไฟล์), `npm run typecheck`, `npm run lint` (ไม่มี error; warning มาจากไฟล์ skill ที่ไม่เกี่ยวข้อง), `npm run build` ผ่าน
