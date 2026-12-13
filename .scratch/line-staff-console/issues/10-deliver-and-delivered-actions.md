# 10: ปุ่มพร้อมส่ง/ส่งสำเร็จ และลิสต์กำลังส่ง

**What to build:** จากการ์ด Received กด พร้อมส่ง แล้วออเดอร์ย้ายไป Delivering และหายจากลิสต์ Received มีลิสต์กำลังส่งที่กด ส่งสำเร็จ เป็น Delivered ได้ การกดซ้ำหรือใช้การ์ดเก่าไม่ได้เปลี่ยนสถานะผิด

**Blocked by:** 03 — วงจรออเดอร์ใหม่ (done), 07 — คำสั่ง `รายการออเดอร์` (done)

**Status:** done

- [x] ปุ่ม พร้อมส่ง บนการ์ด Received เปลี่ยนเป็น Delivering พร้อม history และตอบยืนยัน/ลิสต์ใหม่
- [x] ลิสต์กำลังส่งแสดงใบ Delivering พร้อมปุ่ม ส่งสำเร็จ
- [x] ส่งสำเร็จ เปลี่ยนเป็น Delivered พร้อม history และออกจากลิสต์
- [x] กดปุ่มเดิมซ้ำหรือ version เก่าแล้วได้ข้อความว่าสถานะเปลี่ยนแล้วพร้อมลิสต์ใหม่ ไม่ error เงียบ
- [x] ไม่มีปุ่มหรือสถานะ Preparing
- [x] เทสต์ action/สิทธิ์/version ผ่าน

## Comments

2026-12-13 — ทำเสร็จ:

- `src/line/postback.ts`: สัญญา postback data `action=deliver|delivered&orderId=<uuid>&version=<n>` และ `action=list-received|list-delivering`; parse เข้ม UUID/version ผิดรูปคืน null
- `src/line/received-orders.ts`: การ์ดมี `version`; Received มีปุ่มหลัก `พร้อมส่ง` (postback) + `แก้ไขออเดอร์` เดิม, Delivering มีปุ่ม `ส่งสำเร็จ` เท่านั้น; เพิ่ม `buildDeliveringOrdersMessage` (11 ใบ + บับเบิล "อีก N ใบ", บับเบิลว่าง, เปิดกระดาน `?tab=delivering`) และคำสั่ง `รายการกำลังส่ง`
- `src/orders/received-orders.ts`: รวม query เป็น `listOrdersForLine(status)` และเพิ่ม `listDeliveringOrdersForLine`
- `src/line/order-actions.ts`: จัดการ postback จากผู้ผูก — list ตอบ Flex ของแท็บ; deliver/delivered เรียก transition จริงแล้วตอบ **ลิสต์ใหม่ของแท็บต้นทาง** (ผู้ใช้เลือกให้ตอบลิสต์อย่างเดียว); version เก่า/invalid transition ตอบ "สถานะออเดอร์นี้เปลี่ยนไปแล้ว" + ลิสต์ใหม่; not found/forbidden/ล้มเหลว/ข้อมูลผิดรูปมีข้อความแจ้ง ไม่เงียบ
- `src/line/reply-safe.ts`: แยก helper ตอบแบบ swallow error ที่ใช้ร่วมกับคำสั่ง/ผูกบัญชี
- `src/line/webhook-handler.ts` + route: เพิ่ม deps `loadDeliveringOrders`/`transitionOrder`, summary `actioned`/`stale`; คำสั่ง `รายการกำลังส่ง` อยู่ก่อน intake จึงไม่สร้างออเดอร์
- history มาจาก RPC `transition_order_status` ที่เขียน `public.order_status_history` (from/to/actor/time) ไม่มีสถานะ Preparing
- `scripts/dev/line-sim.mjs` / `docs/local-line-simulation.md`: นับ reply ของ postback, แสดง actioned/stale, รองรับ classification ของ `รายการกำลังส่ง` และเอกสาร action ใหม่
- เทสต์: `tests/line-postback.test.ts`, `tests/line-received-orders.test.ts` (ปุ่ม/ลิสต์กำลังส่ง), `tests/line-order-actions.test.ts` (deliver, delivered, history, กดซ้ำ/stale, postback ผิดรูป, list, คำสั่ง, ผู้ไม่ผูก/กลุ่ม)
- ตรวจผ่าน: `npm test` 440 passed / 21 files, typecheck, eslint; E2E กับ dev server + stub จริง: deliver → delivering v2, กดซ้ำได้ stale, delivered → v3 + `delivered_at`, history 2 แถว, `push=0`
