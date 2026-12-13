# 12: Rich Menu 3 ปุ่ม

**What to build:** Rich Menu ถาวรในแชต OA มีปุ่ม ออเดอร์ใหม่ กำลังส่ง และเปิดกระดาน ที่ใช้งานได้จริง ติดตั้งด้วยขั้นตอนทำมือใน `docs/setup-checklist.md` ข้อ 7.2 (ไม่ใช้สคริปต์) และอัปเดตซ้ำได้โดยไม่สร้างเมนูซ้ำ

**Blocked by:** 07 — คำสั่ง `รายการออเดอร์`, 10 — ปุ่มพร้อมส่ง/ส่งสำเร็จ

**Status:** ready-for-human

- [ ] สร้าง Rich Menu ใน OA Manager ตาม checklist 7.2 สำเร็จ ตั้งเป็น default และเห็นบนมือถือ
- [x] รูปเป็น JPEG/PNG กว้าง 800–2500 px สูง 250–1686 px อัตราส่วนกว้าง/สูงอย่างน้อย 1.45 และไม่เกิน 1MB ตัวอักษรไทยอ่านง่าย
- [x] ปุ่มออเดอร์ใหม่/กำลังส่งยิง postback ที่ handler รองรับ และเปิดกระดานเปิดนอก LINE
- [x] บน LINE for PC ที่ไม่แสดง Rich Menu ยังใช้คำสั่ง รายการออเดอร์ ได้
- [x] ไม่มี secret ถูกพิมพ์หรือ commit (ขั้นตอนทำมือไม่ต้องใช้ token ในเครื่อง)
- [x] เอกสารวิธีติดตั้งและอัปเดตเมนูครบ

## Comments

2026-12-13 — เปลี่ยนแนวทางตามคำขอ: **ไม่ใช้สคริปต์สร้าง Rich Menu** ให้ทำมือตาม `docs/setup-checklist.md` ข้อ 7.2

- ลบ `scripts/setup-rich-menu.ts` และ `tests/line-rich-menu.test.ts`; ย้อน `allowImportingTsExtensions` ใน `tsconfig.json`, `engines.node`, และ npm script `line:rich-menu`
- เก็บรูปที่พร้อมอัปโหลดเป็น `docs/assets/rich-menu.png` (2500×843 PNG, 40 KB, 3 ช่อง ตัวอักษรไทย)
- checklist 7.2 ระบุขั้นตอนใน OA Manager: ชื่อ `Watt Cafe Staff`, chat bar `เมนูร้าน`, ขนาด Compact 2500×843, action ต่อช่อง (`action=list-received`, `action=list-delivering`, URL `${APP_BASE_URL}/?openExternalBrowser=1`), ตั้ง default, ตรวจบนมือถือ, LINE for PC ใช้คำสั่ง, วิธีเปลี่ยนรูป/แก้ปุ่ม
- ไม่มีปุ่มยกเลิก (ticket 11 = wontfix) และยังไม่มี push

**ขั้นที่เหลือ (มนุษย์ทำ):** ทำตาม checklist 7.2 บนมือถือ แล้วติ๊ก AC ข้อแรก
