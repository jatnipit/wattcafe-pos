# 08: line-sim รองรับ postback, burst และ stub ขาออก

**What to build:** นักพัฒนาจำลองคำสั่ง postback ทุก action และข้อความติดกันภายใน 10 วินาทีได้ในเครื่อง โดยดักข้อความที่บอทจะส่งออกเพื่อตรวจ payload ได้ โดยไม่ต้องใช้ LINE จริงหรือแตะ console

**Blocked by:** 06 — ผูก LINE กับบัญชี Staff (done), 07 — คำสั่ง `รายการออเดอร์` (done), 09 — auto-reply หลัง burst (done)

**Status:** done

- [x] line-sim ส่ง postback พร้อม data ได้ และ handler ทำงานเหมือน event จริง
- [x] จำลอง burst หลายข้อความในหน้าต่าง 10 วินาที และเห็นผลว่าบอทตอบครั้งเดียว
  - ตัวจำลองส่ง burst และรอ auto-reply ของ ticket 09 แล้วตรวจว่า reply token ของ burst ถูกใช้ 1 ตัว
- [x] ตั้ง base URL ของ LINE API ไปที่ stub ในเครื่องได้ และ stub แสดง/ตรวจ body ที่จะส่ง
- [x] มีโหมดยืนยันว่าไม่มีการเรียก push
- [x] เอกสาร local simulation อัปเดตวิธีใช้ครบ

## Comments

2026-12-13 — งานส่วนที่ทำได้เสร็จแล้ว เหลือ AC ข้อ 2 ที่ต้องเห็น auto-reply หลัง burst ซึ่งเป็นของ ticket 09:

- `src/line/client.ts`: รับ `baseUrl` (ตัด `/` ท้าย) ค่าเริ่มต้นยังเป็น `https://api.line.me`; route ส่ง `optionalEnv("LINE_API_BASE_URL")` ทำให้ชี้ไป stub บนเครื่องได้โดยไม่กระทบ production
- `src/line/events.ts` / `src/line/webhook-handler.ts`: รับ `postback.data`; postback ผ่าน gate ผู้ผูก + แชต 1:1 แล้วนับใน `summary.postback` โดยยังไม่สร้างข้อความ/ออเดอร์ (action จริงอยู่ ticket 10/11, auto-reply อยู่ ticket 09)
- `scripts/dev/line-stub.mjs` + `npm run dev:line-stub`: stub port 3100 รับ `/v2/bot/message/{reply,push,multicast,broadcast,narrowcast}` ตอบ 200 ทุก kind เพื่อให้เห็น push ได้ชัด, บันทึก body เต็ม และให้ `GET /__stub/summary|requests`, `POST /__stub/reset`; ไม่บันทึก/พิมพ์ authorization header
- `scripts/dev/line-sim.mjs`: เพิ่ม `--link <email>` (ออกรหัสผ่าน RPC จริงแล้วส่ง `ผูก <รหัส>` ทาง webhook; ถ้าผูกแล้วใช้ userId เดิม) และ `--as <email>`; เพิ่ม `--postback <data>` (ใส่ซ้ำได้), `--burst [n]` (แยก request ห่างกัน 1.5 วินาที ภายในหน้าต่าง 10 วินาที), `--stub-url`, `--assert-no-push` และ `--show-payload`; ทุก event มี replyToken ของตัวเอง; จบรอบตรวจว่า reply token ไม่ถูกใช้ซ้ำ; cleanup ปลดลิงก์ `Udev-%` และลบ `line_link_attempts`
- `.env.example`: เพิ่ม `LINE_API_BASE_URL=` (ใช้เฉพาะเครื่อง)
- `docs/local-line-simulation.md` / `docs/setup-checklist.md`: อัปเดตวิธีใช้ `--link`/`--as`, postback, burst, stub, ตัวเลือกทั้งหมด, troubleshooting และตาราง env
- เทสต์: `line-client` ครอบคลุม base URL/ค่าเริ่มต้น, `line-webhook` ครอบคลุม postback ผู้ผูก/กลุ่ม/ผู้ไม่ผูก; รันจริงกับ stub แล้วได้ `reply=... push=0 multicast=0 broadcast=0` และ `reusedReplyTokens=0`
- หมายเหตุ: sim ใช้ผู้ส่งคนเดียวและแยกออเดอร์ด้วย timestamp (`base+0..4s`, group `+60s`, burst `+120s`); ถ้ารันสองรอบห่างกันไม่เกิน 10 วินาที ข้อความจะรวมใบกันตามกติกาจริง (มีหมายเหตุในเอกสาร)
- หลัง code review: `LINE_API_BASE_URL` ถูกจำกัดให้ใช้ได้เฉพาะ host loopback (`localhost`, `127.0.0.1`, `[::1]`) — ค่าอื่นตกกลับไปใช้ LINE จริงพร้อมคำเตือน เพื่อไม่ให้ token หลุดไป host ที่ไม่รู้จัก; sim ฟ้องเมื่อมีคำสั่งที่ต้องตอบแต่ stub ไม่เห็นคำขอ (กันการผ่านแบบหลอก), จำกัด `--burst` สูงสุด 7 ข้อความให้อยู่ในหน้าต่าง 10 วินาที, ปฏิเสธการส่งคำสั่ง `ผูก` ผ่าน `--text` (ต้องใช้ `--link`), และตัด field `userId` ที่ไม่ถูกใช้ใน entry ออก

2026-12-13 — ปิด AC ข้อ 2 หลัง ticket 09 มี auto-reply แล้ว: เมื่อใช้ `--burst` ร่วมกับ stub, sim รอสูงสุด ~15 วินาทีให้ `after()` ปิดหน้าต่าง intake และตอบ จากนั้นตรวจจำนวน reply ทั้งหมด (ผูก + คำสั่ง + auto-reply ต่อใบ) และตรวจว่า reply token ของ burst ถูกใช้เพียง 1 ตัว; E2E จริงได้ `reply=3 push=0` และ `✔ burst รวมเป็นใบเดียวและตอบลิสต์ครั้งเดียว`
