# 04: แก้ไข/ลบเข้า Trash/กู้คืน บนสถานะ Received

**What to build:** ร้านแก้รายการ ราคา ตัวเลือก หรือชื่อลูกค้าของใบ Received ได้ และลบใบที่สร้างผิดเข้า Trash แล้วกู้คืนได้ภายในเวลาที่กำหนด ใบที่ลบต้องไม่โผล่บนกระดานหรือรายงาน

**Blocked by:** 02 — ข้อความสร้างออเดอร์ Received ทันที

**Status:** done

- [x] แก้ไขใบ Received ได้ และ version guard กันคนที่ถือข้อมูลเก่าไม่ให้ทับ (ได้ 409)
- [x] ลบใบ Received เข้า Trash ได้ ใบนั้นหายจากกระดานและรายงาน และกู้คืนกลับมาเป็น Received ได้
- [x] ลบหรือกู้คืนใบ Delivering/Delivered/Cancelled ไม่ได้
- [x] รอบล้างรายวันลบใบใน Trash เมื่อครบ 45 วัน และไม่แตะใบที่ยัง active
- [x] เทสต์ orders/trash/purge ผ่าน

## Comments

- ยึดนโยบาย Trash 45 วันตาม ticket นี้ (แทนกติกาเดิมของ ADR-0007 ที่ลบในรอบล้างถัดไป) และอัปเดต ADR ให้ตรงกัน
- เพิ่ม RPC กลางชื่อ `update_editable_order`, `move_order_to_trash`, `restore_trashed_order` แทน RPC ชื่อ draft เดิม โดยยังรับ `draft` ชั่วคราวจน ticket 05 ถอดออก
- หน้าแก้ไขแสดงเฉพาะสถานะ `received`; Delivering/Delivered/Cancelled เป็น read-only และ API ตอบ `not_deletable`/`not_restorable`/`not_editable`
- เทสต์เต็มผ่าน 350 tests, typecheck/lint (0 errors)/build ผ่าน
