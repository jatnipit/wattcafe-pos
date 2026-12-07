# ตอบ LINE หลังหน่วง 10 วินาทีบน Workers: ผล spike

ทดลองเมื่อ 2026-12-07 เพื่อตอบคำถามของ ticket 01: ถ้า webhook ตอบ `200` ทันที แล้วสั่งงานใน `after()` ให้รอ ~10 วินาทีก่อน reply (เพื่อรวมข้อความที่พิมพ์ติดกัน) Worker จะยังมีชีวิตจนงานจบหรือไม่

**สรุป: ทำได้บน runtime ที่ทดสอบ** — `next dev` และ production build ที่รันบน workerd ผ่าน `wrangler dev` โดย response กลับภายใน 52–192 ms และ callback ที่หน่วง 10 วินาทีทำงานจนจบ รวมถึงเรียก `fetch()` ขาออกได้สำเร็จหลังหน่วง ยังไม่ได้ทดสอบบน edge จริง: เพดานด้านล่างมาจากเอกสาร Cloudflare ไม่ใช่จากการวัดบน production

ข้อจำกัดจริงบน edge มาจากเอกสาร Cloudflare ไม่ใช่จาก workerd ในเครื่อง: `waitUntil()` ต่ออายุได้สูงสุด **30 วินาทีหลังส่ง response** ดังนั้นงบ 10 วินาทีเหลือ headroom ประมาณ 20 วินาทีสำหรับ finalize + เรียก LINE reply

## สิ่งที่ทดลอง

route ชั่วคราว (`app/api/dev/spike-after`) ทำสามอย่าง:

1. บันทึกเวลาเริ่มแล้วตอบ JSON กลับทันที
2. เรียก `after()` ให้ `setTimeout` ตาม `?ms=` แล้ว (ถ้าส่ง `?probe=` มา) `fetch()` URL นั้นหลังหน่วง
3. เก็บเวลาลง module-level `Map` และให้ `GET ?id=` อ่านสถานะได้ เพื่อวัดผลจากภายนอกโดยไม่ต้องดู console ของ dev server

รูปแบบสำคัญที่พิสูจน์ (route ถูกลบหลังบันทึกผลแล้ว):

```ts
import { after } from "next/server";

export async function GET(request: Request) {
  // งานที่ต้องรับประกัน: ทำก่อนตอบ 200
  after(async () => {
    await new Promise((resolve) => setTimeout(resolve, 10_000));
    await fetch(lineReplyUrl, { method: "POST", ... });
  });
  return Response.json({ ok: true }); // ตอบทันที
}
```

สคริปต์วัด (`scripts/dev/spike-after.mjs`) ยิง request แล้ว poll สถานะทุก 1 วินาทีจน `done` หรือ `error`; ถูกลบพร้อม route

> หมายเหตุ: ห้ามใส่ `export const dynamic = "force-dynamic"` เพราะ `nextConfig.cacheComponents` ปฏิเสธ route segment config นี้ (`Route segment config "dynamic" is not compatible with nextConfig.cacheComponents`) — route handler เป็น dynamic อยู่แล้ว

## สภาพแวดล้อม

| รายการ | ค่า |
|---|---|
| OS | Windows (win32) |
| Node | v26.13.0 |
| Next.js | 16.4.6 (`^16.4.6`) |
| vinext | 1.4.7 |
| @vinext/cloudflare | ^1.5.0 |
| Vite | 8.4.1 |
| Wrangler | 4.170.0 |
| workerd ที่ wrangler ใช้ | 1.20261129.1 |
| workerd ที่ top-level/miniflare ใช้ | 1.20261123.1 |
| compatibility date | 2026-12-03 |

## ผลที่วัดได้

เวลาทั้งหมดเป็น ms นับจากเริ่มยิง request; `probe` คือ `fetch()` ขาออกที่เกิดหลังหน่วง

| Runtime | หน่วงที่ขอ | response กลับ | callback เริ่ม | callback จบ | probe |
|---|---:|---:|---:|---:|---|
| `next dev` (port 3000) | 10,000 | 192 | 186 | 10,185 | — |
| `next dev` (port 3000) | 10,000 | 169 | 161 | 10,198 | `200` ที่ 10,198 |
| `wrangler dev` จาก `build:vinext` (port 8787) | 10,000 | 91 | 78 | 10,095 | — |
| `wrangler dev` | 30,000 | 56 | 46 | 30,057 | — |
| `wrangler dev` | 45,000 | 60 | 47 | 45,051 | — |
| `wrangler dev` | 10,000 | 52 | 41 | 10,064 | `200` ที่ 10,064 |

ข้อสังเกต:

- ฝั่งเซิร์ฟเวอร์บันทึก `responseReturnedAt` ห่างจาก `requestReceivedAt` 0–1 ms แปลว่า handler ตอบเกือบทันที; ตัวเลข response ที่เห็นรวม transport และ (เฉพาะครั้งแรก) การ compile
- callback เริ่มเกือบพร้อมกับที่ response ออก ไม่ได้รอให้ client อ่าน body จบ แต่ยังทำงานต่อเนื่องหลัง response ส่งเสร็จ ซึ่งเป็นพฤติกรรมที่ต้องการ
- งานที่หน่วง 45 วินาทีก็จบในเครื่อง **แต่อย่าใช้เป็นหลักฐานว่า edge ให้เกิน 30 วินาที** เพราะ workerd local ไม่จำลองเพดาน `waitUntil`; การถูกตัดที่ 30 วินาทีและพฤติกรรมตอน client ตัดการเชื่อมต่อยังไม่ได้วัดจริง (ดูวิธีทดสอบซ้ำด้านล่าง)

## เพดานจริงจากเอกสาร primary

- `ctx.waitUntil()` ต่ออายุ Worker ได้ **สูงสุด 30 วินาทีหลังส่ง response หรือ client ตัดการเชื่อมต่อ** เป็นเพดานร่วมของทุก `waitUntil()` ใน request เดียวกัน; promise ที่ไม่จบจะถูกยกเลิกและมี warning ใน Workers Logs: `waitUntil() tasks did not complete within the allowed time after invocation end and have been cancelled.` — https://developers.cloudflare.com/workers/runtime-apis/context/#waituntil
- HTTP-triggered Worker ไม่มีเพดาน wall time ระหว่างที่ client ยังเชื่อมต่อ แต่เมื่องานต้องเกิดหลัง response จบ งบเดียวที่ใช้ได้คือ `waitUntil` 30 วินาที — https://developers.cloudflare.com/workers/platform/limits/#duration
- CPU time ไม่นับเวลารอ network: Free 10 ms/request, Paid default 30 วินาที (ปรับได้ถึง 5 นาที) เกินเพดานได้ error 1102 `Worker exceeded resource limits` — https://developers.cloudflare.com/workers/platform/limits/#cpu-time
- Free plan มี 50 subrequests/request; การ reply LINE หนึ่งครั้งนับเป็น 1 subrequest — https://developers.cloudflare.com/workers/platform/limits/#subrequests
- LINE webhook ต้องได้ response ภายใน 2 วินาที; reply token ใช้ได้ครั้งเดียวและภายใน ~1 นาที; reply ไม่กินโควตา — สรุปพร้อมแหล่งอ้างอิงใน `docs/research/line-supabase-primary-facts.md` (A3, A4)

## ผลต่อการออกแบบเฟส 2

> การ reply จากบอทขัด ADR-0002 ("บอทไม่ reply ไม่ push") โดยตั้งใจ; ticket 06 จะเขียน ADR-0009 เพื่อแทน ADR-0002 และแก้ ADR-0006

- ใช้ `after()` ตามแผนได้: งานเขียน DB ที่ต้องรับประกันทำก่อนตอบ `200`; งาน finalize burst + reply ทำใน `after()`
- งบเวลาต่อ request: หน่วง 10 วินาที + finalize + ประกอบ Flex + เรียก reply ต้องจบภายใน 30 วินาที (เหลือ ~20 วินาที) และภายในอายุ reply token 1 นาที
- ถ้าเกิน 30 วินาทีหรือ token หมดอายุ: **ไม่ fallback ไป push** ให้ log แล้วปล่อยให้พนักงานพิมพ์ `รายการออเดอร์` ใหม่ (reply ฟรีและไม่กินโควตา)
- งานใน callback ควรเบา: query ครั้งเดียว, ประกอบ Flex ครั้งเดียว, ยิง reply ครั้งเดียว เพื่อไม่ให้ CPU สะสมเกิน 10 ms ของ Free plan — ถ้าเจอ `exceededCpu` ให้อัปเกรด Workers Paid ตาม ADR-0005
- อย่าเรียก `after()` ใน scope ที่ถูก cache (จะ throw) และอย่าให้ callback พึ่ง state ใน memory ข้าม request เพราะ isolate อาจย้าย/รีสตาร์ต

## ทางถอย (ถ้า production ไม่เป็นไปตามที่วัด)

| ทางเลือก | UX | โควตา/ค่าใช้จ่าย | ความซับซ้อน |
|---|---|---|---|
| ตอบทันทีต่อ event (ไม่หน่วง) | ลิสต์อาจซ้ำหรือมา قبل finalize; ออเดอร์ที่พิมพ์ต่อเนื่องอาจยังไม่ครบ | 0 (reply) | ต่ำสุด — เปลี่ยนแค่จุดเรียก reply |
| Durable Object alarm | หน่วงได้และทน restart; ต้องมี DO ต่อแชต/ต่อร้าน | Free 100,000 requests/วัน, 13,000 GB-s/วัน, storage 5 GB; Paid คิดเกินโควตา | สูง — binding, alarm, state |
| Cloudflare Queue + consumer | หน่วงผ่าน `delaySeconds`, retry ได้ | Free 10,000 ops/วัน; Paid 1M ops/เดือนรวมในแพ็กเกจ แล้ว $0.40/ล้าน | สูง — queue, consumer Worker, DLQ |
| ให้พนักงานกด/พิมพ์ขอใหม่ | ไม่มีการตอบอัตโนมัติ; ช้าสำหรับพนักงาน | 0 | ต่ำสุด |

**คำแนะนำ:** คง `after()` + หน่วง 10 วินาที; ทางถอยแรกคือ "ตอบทันทีต่อ event" เพราะเปลี่ยนน้อยที่สุดและ reply ยังฟรี แต่ทางถอยนี้ขัด acceptance ของ ticket 09 ที่ห้ามตอบก่อนรายการครบ — เลือกเมื่อความเสี่ยงที่จะไม่ได้ตอบเลยสูงกว่าความถูกต้องของลิสต์; ใช้ DO/Queue เฉพาะเมื่อพบว่างานหลัง response หายจริงบน production

## ข้อควรระวังที่พบระหว่างทดลอง

- `npm run dev:vinext` (`vite dev --port 3001`) เริ่มไม่ได้ในเครื่องนี้: workerd ที่ miniflare ใช้รองรับ compatibility date ถึง 2026-11-30 แต่ `wrangler.jsonc` ตั้ง 2026-12-03 ทำให้ได้ `ERR_RUNTIME_FAILURE` — ใช้ `npm run dev` (Next dev) สำหรับพัฒนา และ `npm run build:vinext` + `npm run start:vinext` (port 8787) เมื่อต้องทดสอบ semantics ของ Worker; เป็นปัญหาสภาพแวดล้อมที่มีอยู่ก่อน ticket นี้ ไม่ได้แก้ในรอบนี้
- การ kill `wrangler dev` ระหว่างทดลองทำให้ log ขึ้น `The Workers runtime crashed unexpectedly` — เป็นผลจากการ kill ไม่ใช่ crash ของ Worker

## วิธีทดสอบซ้ำบน Workers จริง (ถ้าต้องการ)

1. สร้าง route ชั่วคราวแบบเดียวกันใน branch ทดสอบ แล้ว deploy ขึ้น staging Worker
2. ยิง `?ms=10000` แล้ววัด response time; ตรวจ Workers Logs ว่าไม่มี warning `waitUntil() tasks did not complete...`
3. ยิง `?ms=35000` เพื่อดูว่า task ถูกยกเลิกหลัง ~30 วินาทีจริงหรือไม่ (คาดว่าจะถูกยกเลิก)
4. ลบ route และ deploy กลับ

## อ้างอิง

- https://developers.cloudflare.com/workers/runtime-apis/context/#waituntil
- https://developers.cloudflare.com/workers/platform/limits/#duration
- https://developers.cloudflare.com/workers/platform/limits/#cpu-time
- https://developers.cloudflare.com/queues/platform/pricing/
- `docs/research/line-supabase-primary-facts.md`
