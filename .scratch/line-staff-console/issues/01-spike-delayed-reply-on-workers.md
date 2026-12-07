# 01: Spike: ตอบ LINE หลังหน่วง 10 วินาทีบน Cloudflare Workers

**What to build:** พิสูจน์ว่าระบบตอบ LINE webhook ด้วย 200 ได้ทันที แล้วยังทำงานต่อเนื่องประมาณ 10 วินาทีเพื่อส่ง reply ได้จริงบน vinext/Cloudflare Workers โดยไม่ถูกตัดกลางทาง ผลลัพธ์คือคำตอบชัดเจนว่าทำได้หรือไม่ พร้อมทางถอยและผลกระทบต่อประสบการณ์ใช้งาน งานนี้ไม่ส่งมอบฟีเจอร์ให้ร้าน และต้องไม่ทิ้งโค้ดทดลองไว้ใน production

**Blocked by:** None (can start immediately)

**Status:** done

- [x] มีการทดลองที่ตอบ 200 ก่อน แล้วทำงานหน่วงประมาณ 10 วินาทีจนจบ ทั้งบน dev server และ `build:vinext` (หรือ Workers จริงถ้าเข้าถึงได้)
- [x] วัดได้ว่าหน่วงได้นานสูงสุดเท่าไร และเกิดอะไรขึ้นเมื่อ worker ถูกตัดหรือหมดเวลา
- [x] สรุปทางถอยที่เลือกได้ (ตอบทันทีต่อ event / Durable Object / Queue) พร้อมผลต่อ UX และโควตา
- [x] บันทึกผลไว้ในเอกสาร research หรือ ADR ที่เกี่ยวข้อง
- [x] ไม่มีโค้ดทดลองหลงเหลือใน production และไม่มี secret ถูกพิมพ์ออกมา

## Comments

2026-12-07 — ทดลองด้วย route + script ชั่วคราวแล้วลบทิ้ง ผลและข้อจำกัดอยู่ใน `docs/research/after-delayed-reply-on-workers.md`

- `next dev`: response 192/169 ms; callback หน่วง 10 วินาทีจบที่ 10,185/10,198 ms และ `fetch()` ขาออกหลังหน่วงได้ `200`
- production build บน `wrangler dev`: response 52–91 ms, callback จบที่ 10,064–10,095 ms และ `fetch()` ขาออกหลังหน่วงได้ `200`
- workerd local ยอมให้หน่วง 45 วินาที แต่เพดานจริงบน edge คือ `waitUntil()` 30 วินาทีหลังส่ง response (จากเอกสาร Cloudflare) จึงเหลือ headroom ~20 วินาทีสำหรับ finalize + reply; การถูกตัดจริงยังไม่ได้วัดบน edge
- ค่าเริ่มต้นคือใช้ `after()` + หน่วง 10 วินาที; ทางถอยเมื่อ production ไม่รักษางานหลัง response คือตอบทันทีต่อ event (ยอมให้ลิสต์ซ้ำ/มาเร็ว) และ DO/Queue เป็นทางเลือกถัดไป
