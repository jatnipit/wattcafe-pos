# 13: เอกสาร ops และ checklist ตั้งค่า/ตรวจรับ

**What to build:** คนที่ไม่ได้อยู่ในบทสนทนานี้สามารถตั้ง LINE console ได้จบในครั้งเดียว: ใส่ secret ตั้ง Rich Menu ผูก LINE ของ Staff ทดสอบบนมือถือ และเข้าใจว่าข้อมูลออเดอร์ปรากฏในแชต Staff อย่างไร

**Blocked by:** 06 — ผูก LINE, 07 — คำสั่ง `รายการออเดอร์`, 08 — line-sim, 09 — ตอบลิสต์อัตโนมัติ, 10 — ปุ่มพร้อมส่ง/ส่งสำเร็จ, 12 — Rich Menu

**Status:** done

- [x] setup checklist ครอบคลุม token/pepper/Worker secret/Rich Menu/การผูก/การทดสอบ และสอดคล้อง `.env.example`
- [x] เอกสาร local simulation อัปเดต postback/burst/stub
- [x] ADR-0009, ADR-0010, GLOSSARY และ spec อ้างอิงกันครบและไม่ขัดกัน
- [x] มีบันทึกความเป็นส่วนตัว: ข้อมูลออเดอร์และชื่อลูกค้าปรากฏในแชต Staff ใครเห็นได้ และไม่มี push ถึงลูกค้า
- [x] checklist ตรวจรับบนมือถือจริงครอบคลุม ผูก/ลิสต์/แก้ไข/พร้อมส่ง/ส่งสำเร็จ/ยกเลิกบนเว็บ (ไม่ใช่ LINE)/Rich Menu/ผู้ส่งไม่ผูกเงียบ
- [x] ไม่มีขั้นตอนใดที่ต้องให้ agent อ่านหรือแก้ไฟล์ `.env` จริง

## Comments

2026-12-13 — ปิดงานเอกสาร:

- `.scratch/line-staff-console/spec.md` (ใหม่): เป้าหมาย, ตารางข้อตัดสินใจ (reply-only, message→Received, intake window, auto-reply ครั้งเดียว, no LINE cancel, Rich Menu ทำมือ), คำศัพท์, สถานะ ticket 01–13 และลิงก์เอกสาร
- `docs/setup-checklist.md`
  - 7.2 Rich Menu ทำมือใน OA Manager ด้วย action ข้อความ/ลิงก์ (OA Manager ไม่มี postback)
  - 7.3 ความเป็นส่วนตัว: ใครเห็นแชต/ข้อมูล, การ์ดไม่แสดงชื่อลูกค้า, ข้อความต้นฉบับอยู่ในแชตเพราะร้านส่งเอง, ไม่มี push ถึงลูกค้า, อายุข้อมูล 45 วัน/1 ปี, ความเสี่ยงเครื่องที่แชร์
  - 10.1 checklist ตรวจรับบนมือถือ: ผูก/รหัสผิด, ผู้ส่งไม่ผูกเงียบ, ข้อความ→ออเดอร์ + auto-reply ครั้งเดียว, burst, คำสั่งทั้งสอง, ปุ่มแก้ไข, พร้อมส่ง/ส่งสำเร็จ, การ์ดเก่า, ยกเลิกบนเว็บเท่านั้น, Rich Menu, no push, กลุ่ม
  - ตาราง env เพิ่ม `DEV_STAFF_EMAILS` และเลิกอ้างจำนวน ".env.hosted ครบ 12 ตัว" ที่ล้าสมัย
- `GLOSSARY.md`: เพิ่ม Reply-only, Intake Window, Order List, Rich Menu พร้อมอ้าง ADR/ticket
- `docs/adr/0009` และ `0010`: เพิ่ม **See also** ไปยัง ADR อีกตัว, GLOSSARY, spec และ setup-checklist
- `.env.example`: หมายเหตุว่า Rich Menu ติดตั้งด้วยมือ ไม่มี env/สคริปต์; ปุ่มเปิดกระดานใช้ `APP_BASE_URL`
- ตรวจแล้ว: `docs/local-line-simulation.md` ครอบ postback/burst/stub/auto-reply ตาม ticket 08–10; ไม่มีขั้นตอนใดในเอกสารให้ agent อ่าน/เขียน `.env` จริง
