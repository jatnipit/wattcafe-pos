# ทดสอบ LINE webhook บนเครื่อง (local)

เอกสารนี้อธิบายวิธีทำให้ข้อความแบบที่ LINE ส่งเข้ามาไปถึง `localhost` ได้ โดยไม่ต้องเปลี่ยน webhook URL ของ LINE จริง

## ทำไมต้องมีตัวจำลอง

LINE Messaging API มี webhook URL ได้ชุดเดียวต่อ channel ซึ่ง production ชี้ไปที่ Worker บน Cloudflare ข้อความที่ส่งจากแอป LINE จึงเข้า Supabase production ไม่ใช่ Supabase local

`scripts/dev/line-sim.mjs` สร้าง payload รูปร่างเดียวกับที่ LINE ส่ง เซ็นด้วย HMAC SHA256 จาก `LINE_CHANNEL_SECRET` ตัวเดียวกับ dev server แล้ว POST เข้า `http://localhost:3000/api/line/webhook` จริง ผลคือได้ทดสอบ:

- route handler และการตรวจลายเซ็น
- การอ่าน dictionary จาก local Supabase
- matcher ที่เลือกคำยาวสุด
- การรวมข้อความในหน้าต่าง 5 วินาที (รวมถึง burst ที่ส่งแยก request)
- postback event พร้อม data, gate ผู้ส่งที่ผูกบัญชี และการเปลี่ยนสถานะจากปุ่ม
- การสร้างออเดอร์ Received และรายการบนกระดาน
- การตอบลิสต์ออเดอร์อัตโนมัติหลังหน้าต่าง 5 วินาทีปิด (ตอบครั้งเดียวต่อใบ) พร้อม loading indicator ระหว่างรอ
- payload ขาออกที่บอทส่งไป LINE ผ่าน stub (reply + loading เท่านั้น ไม่มี push)

โดยไม่ต้องแตะ LINE console และไม่ต้องล็อกอิน Google

## สิ่งที่ต้องเปิดอยู่

1. Supabase local: `npm run db:start`
2. dev server: `npm run dev`
3. `.env.local` มีค่าเหล่านี้ (ไม่ต้องพิมพ์ค่าในแชต)
   - `NEXT_PUBLIC_SUPABASE_URL` ชี้ `http://127.0.0.1:54321`
   - `SUPABASE_SERVICE_ROLE_KEY`
   - `LINE_CHANNEL_SECRET` ตัวเดียวกับที่ dev server ใช้
   - `LINE_CHANNEL_ACCESS_TOKEN` (ใช้ตอบกลับด้วย reply token) และ `LINE_LINK_CODE_PEPPER` (ใช้ hash รหัสผูก) — ใส่ค่าอะไรก็ได้ตอนเทสต์บนเครื่อง
   - `APP_BASE_URL` (ใช้ทำลิงก์ใน Flex ของคำสั่ง `รายการออเดอร์`)
4. (ไม่บังคับ) LINE API stub: `npm run dev:line-stub` และ `LINE_API_BASE_URL=http://127.0.0.1:3100` ใน `.env.local` — ใช้เมื่อต้องการตรวจ payload ขาออกโดยไม่ยิง LINE จริง

> **ตั้งแต่ ticket 06** ระบบรับเฉพาะข้อความจาก LINE ที่ผูกกับบัญชี Staff แล้ว (ADR-0009) ตัวจำลองจึงต้องระบุ `--link <email>` (ผูกบัญชีให้อัตโนมัติผ่านคำสั่ง `ผูก <รหัส>` จริง) หรือ `--as <email>` (ใช้บัญชีที่ผูกอยู่แล้ว) ไม่เช่นนั้นข้อความจะถูกเพิกเฉย (`recorded=0`)

> `npm test` จะ `db reset` และล้างข้อมูล/ผู้ใช้ local แต่ตอนท้ายจะ seed บัญชีจาก `SUPER_ADMIN_EMAIL` / `DEV_STAFF_EMAILS` กลับให้อัตโนมัติ (ถ้าตั้งค่าไว้) ถ้าใช้ `test:watch` หรือต้องการกู้คืนด้วยมือ ให้รัน `npm run db:seed:dev-users`

## รันชุดทดสอบเริ่มต้น

```powershell
npm run dev:line-sim -- --link staff@example.com
```

`--link` จะออกรหัสผูกให้บัญชีนั้นแล้วส่ง `ผูก <รหัส>` ผ่าน webhook จริงหนึ่งครั้ง (ถ้าบัญชีผูก LINE อยู่แล้วจะใช้การผูกเดิม) หลังจากนั้นทุกข้อความในรอบนี้จะมาจาก LINE userId ของตัวจำลองคนเดียว

สคริปต์จะสร้างเมนูที่ชื่อคาบเกี่ยวกัน (ถ้ายังไม่มี) แล้วส่งข้อความ 5 ข้อความติดกันในหน้าต่าง 5 วินาที:

| ข้อความ | เมนูที่ต้องจับได้ | ราคา |
|---|---|---:|
| `ทดสอบชา 1 แก้ว` | `ทดสอบชา` | 25.00 |
| `ทดสอบชาไทย 1 แก้ว` | `ทดสอบชาไทย` | 30.00 |
| `ทดสอบชาเขียว 1 แก้ว` | `ทดสอบชาเขียว` | 31.00 |
| `ทดสอบโกโก้ 1 แก้ว` | `ทดสอบโกโก้` | 35.00 |
| `ทดสอบโกโก้ปั่น 1 แก้ว` | `ทดสอบโกโก้ปั่น` | 42.00 |

เพราะทุกข้อความมาจากผู้ส่งคนเดียวและอยู่ภายใน 5 วินาที ระบบจะรวมเป็น **ใบเดียวที่มี 5 ข้อความ** ผลที่ถูกต้องคือ `ทดสอบโกโก้ปั่น` ต้องถูกจับเป็นเมนูเดียว ไม่ใช่ `ทดสอบโกโก้` + ตัวเลือก `ปั่น`

ตัวอย่างผลลัพธ์:

```text
ผูกบัญชี s***@example.com กับ Udev-... แล้ว
เมนูพร้อมใช้ 5 รายการ (สร้างใหม่ 0, ใช้ของเดิมและปรับราคา 5)

ส่ง 5 ข้อความไป http://localhost:3000/api/line/webhook
webhook: received=5 recorded=5 duplicate=0 ignored=0 listed=0 postback=0 actioned=0 stale=0

ออเดอร์ที่สร้าง:

  261204-006 [received] Udev-...
    ข้อความ: "ทดสอบชา 1 แก้ว"
    ข้อความ: "ทดสอบชาไทย 1 แก้ว"
    ...
    - ทดสอบชา ×1 @ 25.00 = 25.00
    - ทดสอบชาไทย ×1 @ 30.00 = 30.00
    ...

✔ ผลตรงกับที่คาด
```

ถ้า matcher ผิด สคริปต์จะพิมพ์ `✖` พร้อม expected/actual และจบด้วย exit code 1

## ใช้บัญชีที่ผูกอยู่แล้ว

ถ้าเคยผูก LINE กับบัญชี dev ไว้แล้ว ใช้ `--as` เพื่อไม่แตะข้อมูลการผูก:

```powershell
npm run dev:line-sim -- --as staff@example.com --text "โกโก้ปั่น 2 แก้ว"
```

ถ้าบัญชียังไม่ผูก `--as` จะหยุดพร้อมบอกให้ใช้ `--link` แทน (หรือไปผูกเองที่หน้า `/account/line`)

## ใช้ชื่อเมนูจริง

ส่ง `--seed` เป็น `ชื่อ:ราคา` คั่นด้วย comma ราคาเป็นสตางค์:

```powershell
npm run dev:line-sim -- --link staff@example.com --seed "ชา:2500,ชาไทย:3000,ชาเขียว:3000,โกโก้:3500,โกโก้ปั่น:4200"
```

เมนูที่มีอยู่แล้วจะถูกใช้ต่อและปรับราคาตาม seed เมนูที่ยังไม่มีจะถูกสร้างใหม่

ถ้าอยากลบเมนูที่สร้างรอบนี้ด้วย ให้เพิ่ม `--cleanup`:

```powershell
npm run dev:line-sim -- --link staff@example.com --seed "ชา:2500,ชาไทย:3000,ชาเขียว:3000,โกโก้:3500,โกโก้ปั่น:4200" --cleanup
```

> `--cleanup` จะลบออเดอร์/ข้อความที่ขึ้นต้นด้วย `Udev-`, webhook event ที่ขึ้นต้นด้วย `dev-`, เมนู `ทดสอบ%` และเมนูที่สร้างใหม่ในรอบนั้น รวมถึงปลดลิงก์บัญชีที่ผูกด้วย LINE userId ขึ้นต้น `Udev-`

## ส่งข้อความเอง

```powershell
npm run dev:line-sim -- --as staff@example.com --text "โกโก้ปั่น 2 แก้ว" --text "ชาไทย 1 แก้ว"
```

โหมด `--text` จะไม่ตรวจ expected อัตโนมัติ เพราะไม่รู้ว่าข้อความนั้นควรจับเมนูอะไร แต่ยังพิมพ์รายการที่ matcher จับได้ให้ดู

ถ้าข้อความที่ส่งเป็นคำสั่งที่ระบบรองรับ (`รายการออเดอร์` หรือ `รายการกำลังส่ง`) สคริปต์จะไม่คาดหวังว่าต้องมีข้อความในฐานข้อมูล และจะรายงาน `listed` ในผลรวมแทน

## จำลอง postback

ส่ง event แบบ postback พร้อม data ได้ด้วย `--postback` (ใส่ซ้ำได้):

```powershell
npm run dev:line-sim -- --as staff@example.com --postback "action=list-delivering"
npm run dev:line-sim -- --as staff@example.com --postback "action=list-received"
npm run dev:line-sim -- --as staff@example.com --postback "action=deliver&orderId=<uuid>&version=<n>"
npm run dev:line-sim -- --as staff@example.com --postback "action=delivered&orderId=<uuid>&version=<n>"
```

event ที่ส่งมีรูปร่างเหมือนของ LINE จริง (`type: "postback"`, `postback.data`, `replyToken` ของตัวเอง) และผ่าน route, ลายเซ็น และ gate ผู้ผูกคนเดียวกับ event จริง ผลรวมจะแสดง `postback=N actioned=N stale=N`

- `list-received` / `list-delivering` ตอบ Flex ลิสต์ของแท็บนั้น
- `deliver` ย้าย Received → Delivering และตอบลิสต์ Received ใหม่
- `delivered` ย้าย Delivering → Delivered และตอบลิสต์กำลังส่งใหม่
- การ์ดเก่า/version ไม่ตรงได้ข้อความ "สถานะหรือข้อมูลออเดอร์นี้เปลี่ยนไปแล้ว" พร้อมลิสต์ใหม่ (`stale=1`)
- `orderId` และ `version` ดูได้จาก body ของ Flex ที่ตอบ (`--show-payload`) หรือจากแถว `orders` ใน Supabase local — version จะเพิ่มขึ้นทุกครั้งที่เปลี่ยนสถานะ

> ปุ่ม Rich Menu ที่สร้างใน OA Manager ส่งคำสั่ง `รายการออเดอร์`/`รายการกำลังส่ง` จึงทดสอบบนเครื่องด้วย `--text` ได้โดยไม่ต้องติดตั้ง Rich Menu จริง ส่วน action `list-received`/`list-delivering` (postback) ใช้กับเมนูที่สร้างผ่าน Messaging API (ดูวิธีติดตั้งใน `setup-checklist.md` ข้อ 7.2)

## ทดสอบการรวมข้อความ 5 วินาที

```powershell
npm run dev:line-sim -- --as staff@example.com --group
```

สคริปต์จะเพิ่มสองข้อความจากผู้ส่งคนเดียวกันห่างกัน 2 วินาที (timestamp ต่างจากชุดหลัก 60 วินาที เพื่อไม่ให้ปนใบ) และตรวจว่าออกมาเป็นใบเดียวที่มีสองข้อความ

## จำลอง burst

```powershell
npm run dev:line-sim -- --as staff@example.com --burst
```

`--burst` ส่งข้อความแยก request ห่างกัน 1.5 วินาที (ค่าเริ่มต้น 3 ข้อความ ระบุจำนวนได้ เช่น `--burst 4` สูงสุด 4) โดย timestamp อยู่ในหน้าต่าง 5 วินาทีเดียวกัน สคริปต์จะตรวจว่าได้ **ใบเดียว** ที่มีข้อความครบตามจำนวน

ข้อความ burst ใช้ชุดเดียวกับ `--seed`/`--text` หมุนเวียนไปตามจำนวนที่ขอ

## ตรวจ auto-reply หลัง burst

เมื่อใช้ `--burst` ร่วมกับ LINE API stub สคริปต์จะรอประมาณ 5 วินาทีให้ `after()` ของ dev server ปิดหน้าต่าง intake แล้วตอบลิสต์ (ระหว่างนั้นต้องเห็น loading ในแชต/ใน stub) จากนั้นตรวจว่า:

- burst ทั้งชุดรวมเป็นใบเดียว — สคริปต์จะเห็น reply token ของ burst ถูกใช้ **แค่ 1 ตัว**
- จำนวน reply ทั้งหมดตรงกับที่คาด (reply ของการผูกบัญชี + คำสั่ง `รายการออเดอร์` + auto-reply ต่อใบ)
- ไม่มี push/multicast/broadcast และไม่มี reply token ถูกใช้ซ้ำ

> การรอทำให้รอบที่ใช้ `--burst` + stub ช้าลง ~5 วินาที ถ้าไม่ตั้ง stub จะไม่มีการรอและไม่ตรวจ auto-reply

## ตรวจข้อความขาออกด้วย LINE API stub

stub ทำให้เห็น body ที่บอทจะส่งไป LINE โดยไม่ยิง LINE จริง:

1. เปิด terminal แยก:
   ```powershell
   npm run dev:line-stub
   ```
   ค่าเริ่มต้นคือ `http://127.0.0.1:3100` (เปลี่ยนด้วย `--port`)
2. ใน `.env.local` ตั้ง
   ```
   LINE_API_BASE_URL=http://127.0.0.1:3100
   ```
   แล้ว restart `npm run dev`
3. รัน sim พร้อมบังคับตรวจ (คำสั่ง `รายการออเดอร์` ทำให้เกิด reply จริงหนึ่งครั้ง):
   ```powershell
   npm run dev:line-sim -- --as staff@example.com --text "รายการออเดอร์" --assert-no-push
   ```

ผลที่ต้องเห็น:

```text
ขาออกที่ stub: reply=1 push=0 multicast=0 broadcast=0 reply token ซ้ำ=0
ตอบลิสต์อัตโนมัติที่คาด: 0 ใบ
✔ ไม่มีการเรียก push/multicast/broadcast และไม่ใช้ reply token ซ้ำ
```

- ถ้ามีคำสั่งที่ต้องตอบแต่ stub ไม่เห็นคำขอเลย สคริปต์จะพิมพ์ `✖` — มักเกิดจาก dev server ยังไม่ได้ตั้ง `LINE_API_BASE_URL` หรือยังไม่ restart
- ถ้าใช้ `--burst` แล้ว auto-reply ไม่มาถึงภายใน ~15 วินาที สคริปต์จะพิมพ์ `✖` พร้อมจำนวน reply ที่คาด/ได้ — ตรวจ log ของ dev server ว่ามี `line intake finalize failed` หรือ `line intake auto-reply failed` หรือไม่
- ถ้าบอทเผลอเรียก push/multicast/broadcast หรือใช้ reply token ซ้ำ สคริปต์จะพิมพ์ `✖` และ exit code 1
- `--show-payload` พิมพ์ body ที่ส่งออกเต็ม ๆ (เช่น altText และจำนวน bubble ของ Flex)
- ดูเองได้ที่ `GET http://127.0.0.1:3100/__stub/summary` และ `GET /__stub/requests`
- `POST /__stub/reset` ล้างรายการ; sim ล้างให้อัตโนมัติก่อนเริ่มรอบใหม่

> `LINE_API_BASE_URL` เป็นค่าสำหรับเครื่องเท่านั้น ห้ามตั้งใน `.env.hosted` เพราะ production ต้องยิง `https://api.line.me` จริง — โค้ดยอมรับเฉพาะ host `localhost`, `127.0.0.1` และ `[::1]` ค่าอื่นจะถูกเพิกเฉยและกลับไปใช้ LINE จริงพร้อมคำเตือนใน console

## ดูผลบนกระดาน

เปิด `http://localhost:3000` หลังรันสคริปต์ ออเดอร์จะอยู่บนสุดของกระดาน

ถ้าไม่ต้องการให้ข้อมูลทดสอบค้าง:

```powershell
npm run dev:line-sim -- --cleanup-only
```

`--cleanup-only` จะไม่ส่งข้อความใหม่ แต่ลบข้อมูลทดสอบที่ตรงกับ pattern ของสคริปต์ (`ทดสอบ%`, `Udev-%`, `dev-%`) และปลดลิงก์บัญชีที่ผูกด้วย `Udev-%`

> ถ้ารันด้วย `--seed` ที่เป็นชื่อเมนูจริงและไม่ได้ใส่ `--cleanup` ในรอบนั้น เมนูที่สร้างใหม่จะไม่ถูกลบด้วย `--cleanup-only` เพราะไม่ตรง prefix `ทดสอบ%` ให้ใช้ `--cleanup` ตอนรันหรือลบเมนูนั้นเอง

## ตัวเลือกทั้งหมด

```text
--link <email>          ผูกบัญชี Staff ให้ตัวจำลองผ่านคำสั่ง ผูก จริง (ถ้าผูกแล้วใช้ต่อ)
--as <email>            ใช้ LINE userId ที่บัญชีนั้นผูกไว้แล้ว
--seed "ชื่อ:ราคา,..."  เมนูที่ต้องการให้มีก่อนส่ง (ราคาเป็นสตางค์)
--text "ข้อความ"        ส่งข้อความนี้แทนชุดเริ่มต้น (ใส่ซ้ำได้)
--group                 เพิ่มเคสสองข้อความห่างกัน 2 วินาที ต้องได้ใบเดียว
--burst [จำนวน]         ส่งข้อความแยก request ห่างกัน 1.5 วินาที (ค่าเริ่มต้น 3)
--postback "<data>"     ส่ง postback พร้อม data (ใส่ซ้ำได้) เช่น action=list-delivering
--url <url>             ปลายทาง dev server (ค่าเริ่มต้น http://localhost:3000)
--stub-url <url>        ตรวจข้อความขาออกที่ LINE API stub (ค่าเริ่มต้น LINE_API_BASE_URL)
--assert-no-push        บังคับว่าต้องตรวจกับ stub และห้ามมี push/multicast/broadcast
--show-payload          พิมพ์ body ที่บอทส่งออกให้ดูเต็ม ๆ
--cleanup               ลบข้อมูลทดสอบและปลดลิงก์ Udev- หลังจบ
--cleanup-only          ลบข้อมูลทดสอบแล้วจบ ไม่ส่งข้อความ
--allow-remote          อนุญาต Supabase/dev server ที่ไม่ใช่ local (อันตราย)
-h, --help              แสดงวิธีใช้
```

สคริปต์จะหยุดทันทีถ้า `NEXT_PUBLIC_SUPABASE_URL` หรือ `--url` ไม่ใช่ local เพื่อกันเผลอเขียนข้อมูลลง production

## ทางเลือก: ใช้ LINE จริงผ่าน tunnel

ถ้าต้องการให้ข้อความมาจากแอป LINE จริง ๆ ต้องเปิด local ออกอินเทอร์เน็ตชั่วคราว:

1. เปิด tunnel เช่น
   ```powershell
   cloudflared tunnel --url http://localhost:3000
   ```
   หรือ `ngrok http 3000`
2. คัดลอก URL `https://...` ที่ได้
3. ไปที่ LINE Developers → Messaging API → Webhook URL แล้วใส่
   ```text
   https://<tunnel>/api/line/webhook
   ```
4. กด Verify
5. ส่งข้อความจากแอป LINE
6. ดูผลที่ `http://localhost:3000`
7. **เปลี่ยน Webhook URL กลับเป็น production ทันทีหลังเทส**
8. ตรวจว่าระบบตอบเองเฉพาะที่ตั้งใจ: คำสั่ง `ผูก <รหัส>`, คำสั่ง `รายการออเดอร์` และลิสต์ออเดอร์อัตโนมัติหลังข้อความออเดอร์ ตาม ADR-0009 (ไม่มี push)

ข้อควรระวัง:

- ระหว่างที่ชี้ webhook มาที่ tunnel ข้อความจริงจะไม่เข้า production
- tunnel เปิด local ออกอินเทอร์เน็ตชั่วคราว ควรปิดเมื่อเสร็จ
- ถ้าลืมเปลี่ยน webhook กลับ production จะไม่ได้รับข้อความจริง

วิธีนี้ใช้เมื่อต้องการทดสอบ network path จริงเท่านั้น สำหรับทดสอบ matcher และออเดอร์ที่สร้างจากข้อความในชีวิตประจำวันใช้ `npm run dev:line-sim` เร็วกว่าและปลอดภัยกว่า

## แก้ปัญหาที่พบบ่อย

| อาการ | สาเหตุ/วิธีแก้ |
|---|---|
| `เชื่อมต่อ dev server ไม่ได้` | ยังไม่ได้เปิด `npm run dev` หรือ `--url` ผิด port |
| `ต้องระบุ --link <email> หรือ --as <email>` | ระบบเพิกเฉยผู้ส่งที่ไม่ผูก จึงต้องระบุบัญชี Staff ทุกครั้ง |
| `บัญชี ... ยังไม่ผูก LINE — ใช้ --link ...` | `--as` ใช้ได้เฉพาะบัญชีที่ผูกแล้ว ให้ใช้ `--link` หรือผูกที่ `/account/line` |
| `ผูกบัญชีไม่สำเร็จ (linked=0)` | `LINE_LINK_CODE_PEPPER` ใน `.env.local` ไม่ตรงกับ dev server (หรือ dev อ่าน env ไม่ครบ) |
| `เชื่อมต่อ LINE stub ... ไม่ได้` | ยังไม่ได้เปิด `npm run dev:line-stub` หรือ `LINE_API_BASE_URL` ผิด port |
| `✖ คาด reply N ครั้ง แต่ stub ได้ M ครั้ง` | auto-reply ยังมาไม่ครบใน ~12 วินาที ดู log dev server (`intake finalize failed`, `auto-reply failed`, `loading failed`) และตรวจว่า dev server restart หลังตั้ง `LINE_API_BASE_URL` |
| `webhook ตอบ 400 invalid signature` | `LINE_CHANNEL_SECRET` ใน `.env.local` ไม่ตรงกับที่ dev server โหลด หรือแก้ env แล้วยังไม่ restart dev |
| `webhook ตอบ 500 not configured` | dev server อ่าน env ไม่ครบ (รวม `APP_BASE_URL`) ให้ restart `npm run dev` |
| `สร้างเมนูทดสอบไม่สำเร็จ ... duplicate` | มีคำที่ normalize แล้วซ้ำกับเมนูหรือค่าตัวเลือกเดิม เปลี่ยนชื่อใน `--seed` |
| matcher ไม่จับเมนู | เมนูถูกปิดขาย หรือไม่มี priced term; สคริปต์จะเปิดขายและสร้าง term ให้เฉพาะเมนูที่สร้างใหม่ |
| รันสองครั้งติดกันแล้วข้อความไปรวมใบเก่า | ตัวจำลองใช้ผู้ส่งคนเดิมและระบบรวมข้อความที่ห่างกันไม่เกิน 5 วินาที ให้รอ ~5 วินาทีก่อนรันรอบใหม่ หรือล้างด้วย `--cleanup-only` |
| หลัง `npm test` เมนูหาย | `db reset` ล้างข้อมูล local ให้รันสคริปต์ใหม่ |
| หลัง `npm test` ล็อกอินไม่ได้ | บัญชีถูกล้างและยังไม่ได้ตั้ง `SUPER_ADMIN_EMAIL` / `DEV_STAFF_EMAILS` ใน `.env.local` ให้ตั้งแล้วรัน `npm run db:seed:dev-users` |
