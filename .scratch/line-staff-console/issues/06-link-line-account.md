# 06: ผูก LINE กับบัญชี Staff และเปิดช่องทาง reply ขาออก

**What to build:** Staff สร้างรหัสใช้ครั้งเดียวบนเว็บแล้วส่งเข้า LINE OA เพื่อผูกบัญชี LINE ของตัวเองกับบัญชี Staff บอทตอบยืนยันเมื่อผูกสำเร็จ ผู้ส่งที่ยังไม่ผูกถูกเพิกเฉยทั้งสองทาง Super Admin ยกเลิกการเชื่อมได้ และระบบเริ่มใช้ reply token ในการตอบโดยไม่มีการ push ถึงใคร

**Blocked by:** 05 — Contract: ถอด Draft/Preparing ออกจาก enum และโค้ดที่ตายแล้ว

**Status:** done

- [x] Staff ที่ล็อกอินเว็บสร้างรหัส 6 หลักได้ (หมดอายุ 10 นาที ใช้ครั้งเดียว และรหัสเก่าที่ไม่ใช้ถูกยกเลิก)
- [x] ส่ง `ผูก <รหัส>` ในแชต 1:1 กับ OA แล้วผูก LINE กับบัญชีสำเร็จและได้ข้อความยืนยัน
- [x] รหัสผิดหรือหมดอายุได้ข้อความสั้น ๆ และมีการจำกัดจำนวนครั้งที่ลอง
- [x] LINE หนึ่งบัญชีผูกได้คนเดียว และผู้ใช้หนึ่งคนมี LINE ได้หนึ่งบัญชี การผูกซ้ำหรือชนกันถูกปฏิเสธ
- [x] ผู้ส่งที่ยังไม่ผูก ข้อความปกติไม่ถูกบันทึกเป็นออเดอร์และไม่ได้รับการตอบ
- [x] Super Admin เห็นสถานะการเชื่อมและยกเลิกการเชื่อมได้
- [x] ไม่มีการเรียก push/multicast/broadcast การตอบใช้ reply token เท่านั้น
- [x] ADR-0009 ถูกเขียน (แทน ADR-0002 และแก้ ADR-0006) และ `.env.example` มีชื่อตัวแปรที่ต้องใช้โดยไม่ใส่ค่า
- [x] เทสต์การผูก ผู้ไม่ผูก และสิทธิ์ผ่าน

## Comments

2026-12-12 — เริ่มเฟส 2 ด้วย ticket นี้ สิ่งที่ลงไป:

- migration `20261212100000_line_link_accounts.sql`: `users.line_user_id`/`line_linked_at` (unique + pair check), ตาราง `line_link_codes` (เก็บเฉพาะ HMAC hash, partial unique เฉพาะรหัสที่ยัง active), ตาราง `line_link_attempts`, RPC `issue_line_link_code` (ออกใหม่ยกเลิกเก่า/กวาดรหัสหมดอายุ), `redeem_line_link_code` (event ซ้ำ → rate limit 5 ครั้ง/10 นาที → ตรวจรหัส → ผูกแบบล็อก users ก่อน codes), `unlink_line_account`
- `src/line/link.ts`: parse `ผูก <6 หลัก>`, สุ่มรหัสแบบไม่ bias, HMAC-SHA256 + domain + pepper ผ่าน Web Crypto, ข้อความตอบสั้นตาม outcome
- `src/line/client.ts`: reply-only ไป `/v2/bot/message/reply` ไม่มีฟังก์ชัน push/multicast/broadcast
- webhook: gate ผู้ส่งที่ยังไม่ผูก/ถูกระงับ (ไม่บันทึก ไม่สร้างออเดอร์ ไม่ตอบ), รับเฉพาะแชต 1:1 (`source.type === "user"`), คำสั่งผูกกัน event ซ้ำด้วย `webhookEventId`, ตอบด้วย reply token และไม่ push แทน
- หน้า `/account/line` + `POST /api/account/line-code`; `/admin` แสดงสถานะผูกและปุ่มยกเลิก (server action + PATCH API สำหรับเทสต์สิทธิ์)
- ADR-0009 เขียนใหม่, ADR-0002/0006 มี backlink, PRODUCT/GLOSSARY/setup-checklist/`.env.example` อัปเดต (`LINE_LINK_CODE_PEPPER`; access token ใช้เฉพาะ reply)
- เทสต์ใหม่ `line-link` (pure) และ `line-link-account` (DB + API) ครอบคลุมผูกสำเร็จ/รหัสผิด/หมดอายุ/ออกใหม่/rate limit/1:1/ผู้ไม่ผูก/ถูกระงับ/ยกเลิกการเชื่อม/สิทธิ์ Staff
- หมายเหตุ: `line-sim` ยังใช้ userId สุ่มที่ยังไม่ผูก จึงต้องรอ ticket 08 เพิ่มโหมดผูก/stub ก่อนใช้จำลองออเดอร์ (มีหมายเหตุใน `docs/local-line-simulation.md`)
