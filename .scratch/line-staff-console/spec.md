# LINE Staff Console

ร้าน Watt Cafe ใช้ LINE OA เป็นช่องทางรับออเดอร์จากลูกค้าและส่งต่อข้อความให้ Staff ระบบรุ่นนี้เปลี่ยน OA จาก "กล่องข้อความ" ให้เป็นคอนโซลงานประจำวันของ Staff: ข้อความที่ร้านส่งต่อกลายเป็นออเดอร์ทันที ดู/แก้/เลื่อนสถานะได้ทั้งบนเว็บและในแชต โดยไม่มีการ push ถึงลูกค้า

## เป้าหมาย

- Staff ที่ผูก LINE แล้วส่งข้อความออเดอร์เข้า OA แล้วได้ Order Received พร้อมรายการและยอดทันที
- ดูรายการออเดอร์ เปลี่ยนสถานะ และเปิดหน้าแก้ไขจากในแชตได้
- ข้อความติดกันใน 5 วินาทีรวมเป็นใบเดียวและได้ลิสต์ตอบกลับครั้งเดียว
- Rich Menu 3 ปุ่มใช้งานได้จริง และยังใช้คำสั่งข้อความบน LINE for PC ได้
- ไม่มีการ push/multicast/broadcast ถึงใคร; ตอบได้เฉพาะผู้ผูกในแชต 1:1

## ข้อตัดสินใจหลัก

| เรื่อง | ข้อสรุป | อ้างอิง |
|---|---|---|
| ขาออก | ตอบด้วย reply token เท่านั้น, เงียบเมื่อ token ใช้ไม่ได้ | [ADR-0009](../../docs/adr/0009-reply-only-to-linked-staff.md) |
| การสร้างออเดอร์ | ข้อความสร้าง Received ทันที ไม่มีขั้นยืนยัน/ใบร่าง | [ADR-0010](../../docs/adr/0010-message-creates-received-order.md) |
| หน้าต่างรวมข้อความ | 5 วินาทีต่อผู้ส่ง; หลังปิดแล้วเติม fallback ถ้าจับเมนูไม่ได้ | ADR-0010, `src/messages/intake.ts` |
| ตอบลิสต์อัตโนมัติ | ครั้งเดียวต่อใบหลังหน้าต่างปิด ด้วย reply token ของข้อความในหน้าต่าง | ticket 09 |
| Loading indicator | แสดงในแชต 1:1 ระหว่างรอหน้าต่างปิด ไม่ใช่ข้อความ/push และหายทันทีที่ตอบ | ADR-0009, `src/line/client.ts` |
| ยกเลิกจาก LINE | **ไม่ทำ** (`wontfix`) — ยกเลิกผ่านเว็บเท่านั้นตามสิทธิ์เดิม | ticket 11 |
| Rich Menu | สร้างด้วยมือใน OA Manager; ปุ่มข้อความ/ลิงก์ เพราะ OA Manager ไม่มี postback | ticket 12, [setup-checklist 7.2](../../docs/setup-checklist.md) |
| สถานะ | `received → delivering → delivered`; ไม่มี Preparing | ADR-0010, ticket 03 |
| ความเป็นส่วนตัว | ข้อมูลออเดอร์อยู่ในแชต Staff ที่ผูกแล้วเท่านั้น; ไม่มีข้อความถึงลูกค้า | ADR-0009, setup-checklist 7.3 |

## คำศัพท์

ใช้ตาม [GLOSSARY.md](../../GLOSSARY.md): Order, Received, Delivering, Delivered, Cancelled, LINE Link, Link Code, Unlinked Sender, Intake Window, Loading Indicator, Reply-only, Order List

## Ticket

| # | เรื่อง | สถานะ |
|---|---|---|
| 01 | Spike delayed reply บน Workers | done |
| 02 | ข้อความสร้าง Received Order | done |
| 03 | วงจรออเดอร์ Received → Delivering → Delivered | done |
| 04 | แก้ไข/ลบออเดอร์ Received | done |
| 05 | ถอด Preparing | done |
| 06 | ผูก LINE กับ Staff | done |
| 07 | คำสั่ง `รายการออเดอร์` + Flex | done |
| 08 | line-sim: postback/burst/stub | done |
| 09 | ตอบลิสต์อัตโนมัติหลัง burst | done |
| 10 | ปุ่มพร้อมส่ง/ส่งสำเร็จ + ลิสต์กำลังส่ง | done |
| 11 | ยกเลิกจาก LINE | wontfix (ยกเลิกผ่านเว็บ) |
| 12 | Rich Menu 3 ปุ่ม (ทำมือ) | done |
| 13 | เอกสาร ops และ checklist | done |
| 14 | ปรับหน้าตาการ์ดออเดอร์ในแชต | done |

## เอกสารที่เกี่ยวข้อง

- [Setup checklist](../../docs/setup-checklist.md) — LINE channel, secrets, Rich Menu, checklist ตรวจรับบนมือถือ
- [Local LINE simulation](../../docs/local-line-simulation.md) — line-sim, burst, postback, stub
- [GLOSSARY](../../GLOSSARY.md)
- [ADR-0009](../../docs/adr/0009-reply-only-to-linked-staff.md), [ADR-0010](../../docs/adr/0010-message-creates-received-order.md)
