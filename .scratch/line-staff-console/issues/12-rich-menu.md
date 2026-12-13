# 12: Rich Menu 3 ปุ่ม

**What to build:** Rich Menu ถาวรในแชต OA มีปุ่ม ออเดอร์ใหม่ กำลังส่ง และเปิดกระดาน ที่ใช้งานได้จริง และติดตั้งได้ด้วย script ครั้งเดียวโดยไม่ต้องสร้างเมนูซ้ำเมื่อรันอีก

**Blocked by:** 07 — คำสั่ง `รายการออเดอร์`, 10 — ปุ่มพร้อมส่ง/ส่งสำเร็จ

**Status:** ready-for-human

- [ ] script สร้าง Rich Menu แล้วอัปโหลดรูปและตั้งเป็น default สำเร็จ และรันซ้ำได้โดยไม่สร้างขยะ
  - โค้ด/เทสต์/idempotency ผ่านด้วย fake fetch และ `--dry-run`; เหลือรันจริงด้วย token ของ channel ตามข้อ 7.2
- [x] รูปเป็น JPEG/PNG กว้าง 800–2500 px สูงอย่างน้อย 250 px อัตราส่วนกว้าง/สูงอย่างน้อย 1.45 และไม่เกิน 1MB ตัวอักษรไทยอ่านง่าย
- [x] ปุ่มออเดอร์ใหม่/กำลังส่งยิง postback ที่ handler รองรับ และเปิดกระดานเปิดนอก LINE
- [x] บน LINE for PC ที่ไม่แสดง Rich Menu ยังใช้คำสั่ง รายการออเดอร์ ได้
- [x] คนรัน script ใช้ token ของตัวเอง และไม่มี secret ถูกพิมพ์หรือ commit
- [x] เอกสารวิธีติดตั้งและอัปเดตเมนูครบ

## Comments

2026-12-13 — ทำโค้ดและเอกสารเสร็จ เหลือขั้นติดตั้งจริงบน LINE ด้วย token ของร้าน:

- `scripts/setup-rich-menu.ts`: สร้าง config 3 พื้นที่ (ออเดอร์ใหม่/กำลังส่ง/เปิดกระดาน) จากขนาดรูปจริง; list → create → upload content → set default → delete เมนูชื่อ `Watt Cafe Staff` ของรอบก่อน; ถ้าขั้นกลางล้มจะลบเมนูใหม่ทิ้ง; `--dry-run` ตรวจรูป/config โดยไม่เรียก LINE; `--image`/`--base-url` override ได้; ไม่พิมพ์ token
- `scripts/setup-rich-menu.ts` ตรวจรูป PNG/JPEG (parse IHDR/SOF), กว้าง 800–2500, สูง 250–1686, ratio ≥1.45, ≤1MB
- `scripts/assets/rich-menu.png`: 2500×843 PNG 3 ช่อง ตัวอักษรไทย "ออเดอร์ใหม่ / กำลังส่ง / เปิดกระดาน" (40 KB)
- `package.json`: `npm run line:rich-menu` (โหลด `.env` + `.env.local`), `engines.node >= 22.18` สำหรับ type stripping; เอกสารใช้ `.env.hosted` สำหรับ production
- `tsconfig.json`: เปิด `allowImportingTsExtensions` เพื่อให้ `tsc` ยอมรับ import `.ts` ของ script (Node ไม่อ่าน tsconfig; Node 26 รัน `.ts` ได้เอง)
- `tests/line-rich-menu.test.ts`: config 3 areas เต็มความกว้าง, postback ตรงกับ `parseOrderPostback`, URI เปิดนอก LINE, stale ids, validation รูป/ไฟล์จริง, sync ครั้งแรก/รันซ้ำ/ล้มกลางทาง/ลบของเก่าล้มบางรายการ (fake fetch)
- `docs/setup-checklist.md` ข้อ 7.2 + `docs/local-line-simulation.md`: วิธีติดตั้ง/อัปเดต/ตรวจบนมือถือ, LINE for PC ใช้คำสั่ง, และทดสอบ postback บนเครื่องได้โดยไม่ต้องติดตั้ง Rich Menu
- ตรวจผ่าน: `npm test` (exit 0), `tsc --noEmit`, eslint, `node scripts/setup-rich-menu.ts --dry-run` แสดงรูป 2500×843 และ config ครบ

**ขั้นที่เหลือ (มนุษย์ทำ):** รัน `node --env-file-if-exists=.env.hosted scripts/setup-rich-menu.ts` ด้วย token จริง แล้วตรวจเมนูบนมือถือตาม checklist 7.2
