# ทดสอบ LINE webhook บนเครื่อง (local)

เอกสารนี้อธิบายวิธีทำให้ข้อความแบบที่ LINE ส่งเข้ามาไปถึง `localhost` ได้ โดยไม่ต้องเปลี่ยน webhook URL ของ LINE จริง

## ทำไมต้องมีตัวจำลอง

LINE Messaging API มี webhook URL ได้ชุดเดียวต่อ channel ซึ่ง production ชี้ไปที่ Worker บน Cloudflare ข้อความที่ส่งจากแอป LINE จึงเข้า Supabase production ไม่ใช่ Supabase local

`scripts/dev/line-sim.mjs` สร้าง payload รูปร่างเดียวกับที่ LINE ส่ง เซ็นด้วย HMAC SHA256 จาก `LINE_CHANNEL_SECRET` ตัวเดียวกับ dev server แล้ว POST เข้า `http://localhost:3000/api/line/webhook` จริง ผลคือได้ทดสอบ:

- route handler และการตรวจลายเซ็น
- การอ่าน dictionary จาก local Supabase
- matcher ที่เลือกคำยาวสุด
- การรวมข้อความในหน้าต่าง 10 วินาที
- การสร้างออเดอร์ Received และรายการบนกระดาน

โดยไม่ต้องแตะ LINE console และไม่ต้องล็อกอิน Google

## สิ่งที่ต้องเปิดอยู่

1. Supabase local: `npm run db:start`
2. dev server: `npm run dev`
3. `.env.local` มีค่าเหล่านี้ (ไม่ต้องพิมพ์ค่าในแชต)
   - `NEXT_PUBLIC_SUPABASE_URL` ชี้ `http://127.0.0.1:54321`
   - `SUPABASE_SERVICE_ROLE_KEY`
   - `LINE_CHANNEL_SECRET` ตัวเดียวกับที่ dev server ใช้
   - `LINE_CHANNEL_ACCESS_TOKEN` (ใช้ตอบกลับด้วย reply token) และ `LINE_LINK_CODE_PEPPER` (ใช้ hash รหัสผูก) — ใส่ค่าอะไรก็ได้ตอนเทสต์บนเครื่อง

> **ตั้งแต่ ticket 06** ระบบรับเฉพาะข้อความจาก LINE ที่ผูกกับบัญชี Staff แล้ว (ADR-0009) และ `line-sim` เวอร์ชันนี้ยังสร้าง LINE userId สุ่มที่ยังไม่ผูก ข้อความจึงถูกเพิกเฉย (`recorded=0`) จนกว่า ticket 08 จะเพิ่มโหมดผูกบัญชี/stub ขาออกให้ตัวจำลอง

> `npm test` จะ `db reset` และล้างข้อมูล/ผู้ใช้ local แต่ตอนท้ายจะ seed บัญชีจาก `SUPER_ADMIN_EMAIL` / `DEV_STAFF_EMAILS` กลับให้อัตโนมัติ (ถ้าตั้งค่าไว้) ถ้าใช้ `test:watch` หรือต้องการกู้คืนด้วยมือ ให้รัน `npm run db:seed:dev-users`

## รันชุดทดสอบเริ่มต้น

```powershell
npm run dev:line-sim
```

สคริปต์จะสร้างเมนูที่ชื่อคาบเกี่ยวกัน (ถ้ายังไม่มี) แล้วส่งข้อความ 5 ข้อความจากผู้ส่งคนละคน:

| ข้อความ | เมนูที่ต้องจับได้ | ราคา |
|---|---|---:|
| `ทดสอบชา 1 แก้ว` | `ทดสอบชา` | 25.00 |
| `ทดสอบชาไทย 1 แก้ว` | `ทดสอบชาไทย` | 30.00 |
| `ทดสอบชาเขียว 1 แก้ว` | `ทดสอบชาเขียว` | 31.00 |
| `ทดสอบโกโก้ 1 แก้ว` | `ทดสอบโกโก้` | 35.00 |
| `ทดสอบโกโก้ปั่น 1 แก้ว` | `ทดสอบโกโก้ปั่น` | 42.00 |

ผลที่ถูกต้องคือ `ทดสอบโกโก้ปั่น` ต้องถูกจับเป็นเมนูเดียว ไม่ใช่ `ทดสอบโกโก้` + ตัวเลือก `ปั่น`

ตัวอย่างผลลัพธ์:

```text
เมนูพร้อมใช้ 5 รายการ (สร้างใหม่ 0, ใช้ของเดิมและปรับราคา 5)

ส่ง 5 ข้อความไป http://localhost:3000/api/line/webhook
webhook: received=5 recorded=5 duplicate=0 ignored=0

ออเดอร์ที่สร้าง:

  261204-006 [received] Udev-...
    ข้อความ: "ทดสอบชา 1 แก้ว"
    - ทดสอบชา ×1 @ 25.00 = 25.00
    รวม 25.00 บาท

  ...

✔ ผลตรงกับที่คาด
```

ถ้า matcher ผิด สคริปต์จะพิมพ์ `✖` พร้อม expected/actual และจบด้วย exit code 1

## ใช้ชื่อเมนูจริง

ส่ง `--seed` เป็น `ชื่อ:ราคา` คั่นด้วย comma ราคาเป็นสตางค์:

```powershell
npm run dev:line-sim -- --seed "ชา:2500,ชาไทย:3000,ชาเขียว:3000,โกโก้:3500,โกโก้ปั่น:4200"
```

เมนูที่มีอยู่แล้วจะถูกใช้ต่อและปรับราคาตาม seed เมนูที่ยังไม่มีจะถูกสร้างใหม่

ถ้าอยากลบเมนูที่สร้างรอบนี้ด้วย ให้เพิ่ม `--cleanup`:

```powershell
npm run dev:line-sim -- --seed "ชา:2500,ชาไทย:3000,ชาเขียว:3000,โกโก้:3500,โกโก้ปั่น:4200" --cleanup
```

> `--cleanup` จะลบออเดอร์/ข้อความที่ขึ้นต้นด้วย `Udev-`, webhook event ที่ขึ้นต้นด้วย `dev-`, เมนู `ทดสอบ%` และเมนูที่สร้างใหม่ในรอบนั้น

## ส่งข้อความเอง

```powershell
npm run dev:line-sim -- --text "โกโก้ปั่น 2 แก้ว" --text "ชาไทย 1 แก้ว"
```

โหมด `--text` จะไม่ตรวจ expected อัตโนมัติ เพราะไม่รู้ว่าข้อความนั้นควรจับเมนูอะไร แต่ยังพิมพ์รายการที่ matcher จับได้ให้ดู

## ทดสอบการรวมข้อความ 10 วินาที

```powershell
npm run dev:line-sim -- --group
```

สคริปต์จะส่งสองข้อความจากผู้ส่งคนเดียวกันห่างกัน 2 วินาที และตรวจว่าออกมาเป็นใบเดียวที่มีสองข้อความ

## ดูผลบนกระดาน

เปิด `http://localhost:3000` หลังรันสคริปต์ ออเดอร์จะอยู่บนสุดของกระดาน

ถ้าไม่ต้องการให้ข้อมูลทดสอบค้าง:

```powershell
npm run dev:line-sim -- --cleanup-only
```

`--cleanup-only` จะไม่ส่งข้อความใหม่ แต่ลบข้อมูลทดสอบที่ตรงกับ pattern ของสคริปต์ (`ทดสอบ%`, `Udev-%`, `dev-%`)

> ถ้ารันด้วย `--seed` ที่เป็นชื่อเมนูจริงและไม่ได้ใส่ `--cleanup` ในรอบนั้น เมนูที่สร้างใหม่จะไม่ถูกลบด้วย `--cleanup-only` เพราะไม่ตรง prefix `ทดสอบ%` ให้ใช้ `--cleanup` ตอนรันหรือลบเมนูนั้นเอง

## ตัวเลือกทั้งหมด

```text
--seed "ชื่อ:ราคา,..."  เมนูที่ต้องการให้มีก่อนส่ง (ราคาเป็นสตางค์)
--text "ข้อความ"        ส่งข้อความนี้แทนชุดเริ่มต้น (ใส่ซ้ำได้)
--group                 เพิ่มเคสสองข้อความห่างกัน 2 วินาที ต้องได้ใบเดียว
--url <url>             ปลายทาง dev server (ค่าเริ่มต้น http://localhost:3000)
--cleanup               ลบข้อมูลทดสอบหลังจบ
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
8. ตรวจว่า auto-reply และ greeting ยังปิดอยู่ (ระบบตอบเองเฉพาะคำสั่งผูกบัญชีตาม ADR-0009)

ข้อควรระวัง:

- ระหว่างที่ชี้ webhook มาที่ tunnel ข้อความจริงจะไม่เข้า production
- tunnel เปิด local ออกอินเทอร์เน็ตชั่วคราว ควรปิดเมื่อเสร็จ
- ถ้าลืมเปลี่ยน webhook กลับ production จะไม่ได้รับข้อความจริง

วิธีนี้ใช้เมื่อต้องการทดสอบ network path จริงเท่านั้น สำหรับทดสอบ matcher และออเดอร์ที่สร้างจากข้อความในชีวิตประจำวันใช้ `npm run dev:line-sim` เร็วกว่าและปลอดภัยกว่า

## แก้ปัญหาที่พบบ่อย

| อาการ | สาเหตุ/วิธีแก้ |
|---|---|
| `เชื่อมต่อ dev server ไม่ได้` | ยังไม่ได้เปิด `npm run dev` หรือ `--url` ผิด port |
| `webhook ตอบ 400 invalid signature` | `LINE_CHANNEL_SECRET` ใน `.env.local` ไม่ตรงกับที่ dev server โหลด หรือแก้ env แล้วยังไม่ restart dev |
| `webhook ตอบ 500 not configured` | dev server อ่าน env ไม่ครบ ให้ restart `npm run dev` |
| `สร้างเมนูทดสอบไม่สำเร็จ ... duplicate` | มีคำที่ normalize แล้วซ้ำกับเมนูหรือค่าตัวเลือกเดิม เปลี่ยนชื่อใน `--seed` |
| matcher ไม่จับเมนู | เมนูถูกปิดขาย หรือไม่มี priced term; สคริปต์จะเปิดขายและสร้าง term ให้เฉพาะเมนูที่สร้างใหม่ |
| หลัง `npm test` เมนูหาย | `db reset` ล้างข้อมูล local ให้รันสคริปต์ใหม่ |
| หลัง `npm test` ล็อกอินไม่ได้ | บัญชีถูกล้างและยังไม่ได้ตั้ง `SUPER_ADMIN_EMAIL` / `DEV_STAFF_EMAILS` ใน `.env.local` ให้ตั้งแล้วรัน `npm run db:seed:dev-users` |
