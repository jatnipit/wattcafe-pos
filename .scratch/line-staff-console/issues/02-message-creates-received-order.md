# 02: ข้อความสร้างออเดอร์ Received ทันที ไม่มีขั้นยืนยัน

**What to build:** ข้อความที่ร้านส่งเข้ามาใน LINE OA (ที่ไม่ใช่คำสั่ง) กลายเป็น Order สถานะ Received พร้อมเลขที่ รายการ และยอดทันที โดยไม่ต้องกดยืนยัน ถ้าจับเมนูไม่ได้เลย ระบบเติมรายการเดียวด้วยข้อความต้นฉบับและราคาเริ่มต้น พร้อมทำเครื่องหมายว่าจับเมนูไม่ได้ กระดานและหน้า Order ไม่มีขั้น "แก้ไขและยืนยัน" อีกต่อไป

**Blocked by:** None (can start immediately)

**Status:** done

- [x] ข้อความใหม่สร้าง Order Received ที่มีเลขที่และยอดทันที ไม่มีปุ่มหรือขั้นตอนยืนยัน
- [x] ข้อความติดกันภายใน 10 วินาทีจากผู้ส่งเดียวกันยังรวมเป็นใบเดียว และการเติมรายการ fallback เกิดหลังจบหน้าต่างเท่านั้น (ไม่สร้างรายการปลอมระหว่างทาง)
- [x] ใบที่จับเมนูไม่ได้มีป้ายบอกชัดบนกระดานและในข้อมูลที่ API ส่งกลับ
- [x] ไม่มี Order ใหม่ที่เกิดเป็น Draft และ UI ไม่แสดงคำว่า Draft หรือรอยืนยัน
- [x] ADR-0010 อธิบายการเปลี่ยนนี้และระบุว่าแทน ADR-0003
- [x] เทสต์ intake/finalize/board ผ่าน และ typecheck/lint/build ผ่าน

## Comments

2026-12-08 — เปลี่ยน intake เป็น `attach_message_to_received` + `finalize_received_intake` (migration `20261208100000_received_intake.sql`) ข้อความสร้าง Received ทันทีและรวม burst ตาม `sent_at` 10 วินาที ส่วน finalize อิง `updated_at` ของฐานข้อมูลและตั้งเวลาด้วย `after()` หลังตอบ webhook 10.25 วินาที ใบที่ไม่มีรายการจริงได้ fallback หลังหน้าต่างปิดพร้อม `intake_unmatched` สำหรับป้ายบนกระดาน หน้า Order เป็น read-only และไม่มีปุ่มยืนยัน/adapter ของ draft แล้ว ปรับเทสต์ legacy draft ให้จำลองใบร่างผ่าน SQL เพื่อคง coverage ของ ticket 03/05

ตรวจแล้ว: `npm test` 347 passed, `npm run typecheck`, `npm run lint` (ไม่มี error; warning มาจากไฟล์ skill ที่ไม่เกี่ยวข้อง), `npm run build` ผ่าน

