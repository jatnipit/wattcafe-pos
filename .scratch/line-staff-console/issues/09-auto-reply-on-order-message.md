# 09: ตอบลิสต์อัตโนมัติเมื่อมีข้อความออเดอร์

**What to build:** เมื่อมีข้อความที่ไม่ใช่คำสั่งเข้ามา ระบบสร้าง Order Received แล้วตอบลิสต์ออเดอร์ครั้งเดียวหลัง burst จบประมาณ 10 วินาที ไม่ตอบซ้ำ ไม่ตอบก่อนรายการครบ และไม่เปลี่ยนไปใช้ push เมื่อ reply token ใช้ไม่ได้

**Blocked by:** 01 — Spike delayed reply, 02 — ข้อความสร้างออเดอร์ Received ทันที, 07 — คำสั่ง `รายการออเดอร์`

**Status:** done

- [x] forward 1 ข้อความแล้วได้ลิสต์ 1 ครั้งภายในประมาณ 10 วินาที และใบใหม่ปรากฏในลิสต์
- [x] forward หลายข้อความติดกันแล้วรวมเป็นออเดอร์เดียวและได้ลิสต์ครั้งเดียว
- [x] ใบที่จับเมนูไม่ได้ถูก finalize เป็นรายการและราคาเริ่มต้นก่อนสร้างลิสต์
- [x] reply token ถูกใช้ครั้งเดียว ถ้าหมดอายุหรือถูกใช้แล้วระบบไม่ push แทนและบันทึก log
- [x] webhook ยังตอบ 200 ภายใน 2 วินาที
- [x] เทสต์จังหวะ burst/finalize ผ่านด้วย fake timers

## Comments

2026-12-13 — ทำเสร็จ:

- `src/line/intake-auto-reply.ts`: `runIntakeAutoReply()` รอ `10_250 ms` (หน้าต่าง 10s + เผื่อ) แล้ว `finalizeIntake`; ถ้า `not_due` ลองซ้ำอีก `1_000 ms`; จากนั้นจองสิทธิ์ตอบด้วย `claimIntakeReply` ก่อนโหลดลิสต์และ `reply` — ใช้ `buildReceivedOrdersMessage` ตัวเดียวกับคำสั่ง `รายการออเดอร์`
- ไม่เก็บ reply token ลงฐานข้อมูล: handler เก็บ `orderId → replyToken` (token ล่าสุดของใบนั้นชนะ) แล้วส่งต่อให้ `after()` ของ route ซึ่งถือไว้ในหน่วยความจำ ~10 วินาที (ADR-0009 ยังจริง)
- `supabase/migrations/20261213100000_intake_auto_reply.sql`: `orders.intake_replied_at` + RPC `claim_intake_reply(uuid)` แบบ atomic (ต้อง finalize แล้ว ยังไม่เคยตอบ และไม่ถูกลบ) ทำให้ burst หลาย request/job ตอบครั้งเดียว; ค่าไม่ถูกล้างแม้ข้อความมาช้าแล้ว reopen หน้าต่าง
- `src/line/webhook-handler.ts`: เปลี่ยน dependency เป็น `scheduleIntakeReply(targets)`; คำสั่ง `ผูก`, `รายการออเดอร์` และ postback ไม่ตั้งเวลา (ไม่มีออเดอร์ใหม่)
- `app/api/line/webhook/route.ts`: ใช้ `after(() => runIntakeAutoReply(...))` จึงตอบ 200 ก่อนงานหน่วง; reply ล้มเหลว/หมดอายุ log แล้วจบ ไม่ push แทน
- เทสต์: `tests/intake-auto-reply.test.ts` (fake timers: ตอบครั้งเดียว, burst 3 job, `not_due` retry, claim แพ้, token ใช้ไม่ได้, ไม่มี token, finalize ล้ม), `tests/received-orders.test.ts` (claim ครั้งเดียวหลัง finalize, token ล่าสุดชนะ), `tests/line-webhook.test.ts` (คำสั่ง/postback ไม่ตั้งเวลา)
- `scripts/dev/line-sim.mjs`: เมื่อใช้ `--burst` + stub จะรอ auto-reply สูงสุด ~15 วินาที ตรวจจำนวน reply ที่คาด และตรวจว่า reply token ของ burst ถูกใช้เพียง 1 ตัว; อัปเดต `docs/local-line-simulation.md` และ ADR-0009
- ตรวจผ่าน: `npm test` 423 passed / 19 files, typecheck, eslint และ E2E จริงกับ dev server + stub: `reply=3 push=0`, burst 7 ข้อความได้ใบเดียวและ reply token ของ burst ใช้ 1 ตัว
