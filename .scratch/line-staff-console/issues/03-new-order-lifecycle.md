# 03: วงจรออเดอร์ใหม่ Received → Delivering → Delivered

**What to build:** ร้านไล่ออเดอร์จาก Received ไป Delivering แล้ว Delivered ได้บนกระดาน ยกเลิกได้ตามสิทธิ์ ทุกการเปลี่ยนสถานะมีร่องรอยว่าใครทำเมื่อไร ไม่มีสถานะ Preparing และรายงาน/Trash ไม่มีแนวคิด draft หลงเหลือ

**Blocked by:** 02 — ข้อความสร้างออเดอร์ Received ทันที

**Status:** ready-for-agent

- [ ] Received → Delivering → Delivered ทำงานตามลำดับ ข้ามหรือย้อนได้ 409
- [ ] ไม่มี Preparing ใน UI, API หรือ transition
- [ ] Staff ยกเลิกได้ถึง Received ที่ Delivering ต้องเป็น Super Admin และเหตุผลยังบันทึกได้ (ช่องทาง LINE จะเติมให้อัตโนมัติในภายหลัง)
- [ ] ทุก transition เขียน history (จาก/ไป/ผู้ทำ/เวลา)
- [ ] Delivered และ Cancelled เปลี่ยนสถานะต่อไม่ได้
- [ ] รายงานรายวันและ Trash ไม่มี special case ของ draft/preparing ที่ทำให้ยอดหรือรายการผิด
- [ ] เทสต์ lifecycle/report/trash ผ่าน
