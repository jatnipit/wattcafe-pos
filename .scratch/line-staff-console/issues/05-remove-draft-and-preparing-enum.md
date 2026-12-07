# 05: Contract: ถอด Draft/Preparing ออกจาก enum และโค้ดที่ตายแล้ว

**What to build:** หลังไม่มีโค้ดเขียนหรืออ่านสถานะ Draft/Preparing แล้ว ให้จัดระเบียบฐานข้อมูลให้เหลือเฉพาะ Received, Delivering, Delivered, Cancelled และลบ RPC คำศัพท์ และเทสต์ที่ตายแล้ว โดย migrate ใบเก่าให้เป็น Received ได้โดยไม่ทำให้ข้อมูลหาย งานนี้คือขั้น contract ของ expand–contract เพื่อให้ CI เขียวตลอด

**Blocked by:** 02 — ข้อความสร้างออเดอร์ Received ทันที, 03 — วงจรออเดอร์ใหม่, 04 — แก้ไข/ลบเข้า Trash/กู้คืน

**Status:** ready-for-agent

- [ ] migration ทำงานบนสำเนา DB ที่มีใบ draft/preparing อยู่ และใบเหล่านั้นกลายเป็น Received
- [ ] enum ของสถานะเหลือ 4 ค่า และไม่มีฟังก์ชัน/โค้ด/เทสต์อ้างถึง draft/preparing
- [ ] `grep` ทั้ง repo ไม่เหลือการอ้างถึง draft/preparing ในฐานะสถานะ (ยกเว้นบันทึกประวัติ ADR)
- [ ] กระดาน รายงาน Trash และเทสต์ทั้งหมดผ่านหลัง rebuild
- [ ] GLOSSARY/spec/ADR ไม่มีนิยาม Draft หรือ Preparing ที่ยังใช้งาน
