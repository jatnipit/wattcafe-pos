# Design brief — กระดานออเดอร์ + หน้า detail

สถานะ: รอยืนยัน brief ก่อนลงโค้ด
โหมดของ surface: **Operate**
วันที่: 2026-12-11
ที่มา: grilling 4 รอบ + `PRODUCT.md`

---

## 1. Job and audience

- **Staff** ยืนที่เคาน์เตอร์ มือถือข้างหนึ่ง มืออีกข้างทำเครื่องดื่ม ต้องตอบคำถามเดิมทุกชั่วโมง: _"ใบไหนต้องทำต่อ และทำเสร็จหรือยัง"_
- **Super Admin** ทำงานเดียวกับ Staff และเป็นคนเดียวที่ยกเลิกใบ `Delivering` ได้
- งานหลักของกระดาน: เห็นงานที่ยังไม่จบทั้งหมดในจอเดียว แล้วกดจบในแตะเดียว
- งานหลักของหน้า detail: เปิดใบเดียวแล้วอ่านข้อความลูกค้าเต็ม ๆ แก้รายการ บันทึกการชำระเงิน และเปลี่ยนสถานะได้จบในหน้า โดยไม่ต้องเลื่อนหาปุ่ม

## 2. Outcome and proof

- **ประสบการณ์หลักที่ต้องดีขึ้น:** เลื่อนกระดานแล้วไม่ต้องกวาดสายตาผ่านใบที่จบแล้ว 40–50 ใบเพื่อหาใบที่ต้องทำ
- **หลักฐานว่าสำเร็จ:** active 5–7 ใบเห็นครบในหนึ่งจอที่ 390×844; เปลี่ยนสถานะจบได้ด้วยการแตะครั้งเดียว (received) หรือแตะแล้วยืนยัน (delivered); ข้อความลูกค้าอ่านได้เต็มไม่ต้องเปิดหน้าใหม่
- **ความจริงเฉพาะของผลิตภัณฑ์นี้:** ข้อความคือออเดอร์ ไม่ใช่เมนู — ร้านอ่านข้อความก่อนเสมอ แล้วค่อยดูเมนูที่ระบบเดา
- อ้างอิง: NFR-001, NFR-002, FR-019, FR-043, FR-044, ADR-0002, ADR-0003

## 3. Selected direction

- **Visual authority:** ระบบเดิม (วอร์มคาเฟ่, Noto Sans Thai, ขอบบาง ไม่มีเงา, ส้มอิฐใช้เฉพาะสิ่งที่ต้องลงมือ) — refine ไม่ rebrand
- **Structural thesis:** กระดานคือ **คิวงาน** ไม่ใช่ฟีด รวมทุกสถานะในลิสต์เดียวคือสาเหตุที่งานหลุด; การ์ดคือ **ข้อความลูกค้า** ไม่ใช่ตารางเมนู
- **Sequence:** ต้องทำ → กำลังส่ง → จบแล้ว (แท็บ)
- **Focal moment:** ปุ่มหลักสีส้มหนึ่งปุ่มต่อการ์ด คือสิ่งที่ตาทั้งหมดควรวิ่งไปหา
- **Implementation consequence:** ต้องแยก query active/จบแล้ว, เพิ่ม `version` และสถานะการชำระเงินบนแถวกระดาน, ทำ shell ร่วมที่มี bottom tabs, และแทน `window.prompt` ด้วย dialog จริง

## 4. Scope and boundaries

**อยู่ในขอบเขต**

- `app/page.tsx` (กระดาน), `app/orders/[id]/page.tsx` (detail)
- component ลูกที่ผูกกับสองหน้านี้: `order-editor.tsx`, `order-actions.tsx`, `payment-panel.tsx` (เฉพาะ layout/interaction ไม่แก้ business logic), `board-realtime.tsx` (pill)
- `src/orders/queries.ts` (รูปทรงข้อมูลของกระดาน) และ pure helper ใหม่สำหรับจัดกลุ่ม/เวลารอ
- `src/ui/styles.ts`, `src/ui/app-nav.tsx` และ markup header ของ `reports` / `trash` / `admin*` แบบ mechanical เพื่อใช้ shell เดียวกัน (ไม่แตะพฤติกรรม)
- `app/orders/[id]/` ต้องไม่เปลี่ยน API contract

**ห้ามแตะ**

- ตรรกะรายงาน ถังขยะ แอดมิน และ API/RLS/schema ทั้งหมด
- จำนวนสถานะ (4 ค่า) ลำดับการเปลี่ยน สิทธิ์ยกเลิก version guard realtime 30 วินาที
- ข้อความไทยที่เป็นข้อมูลจริง (ชื่อเมนู ข้อความลูกค้า) — ห้ามแก้หรือย่อ
- ไม่เพิ่ม dependency ใหม่ (รวมถึง icon library)

**Anti-goals**

- ไม่ทำ kanban หรือลากการ์ด
- ไม่แสดงชื่อลูกค้าบนกระดาน
- ไม่ตัด/ย่อ/clamp ข้อความลูกค้าที่ไหนเลย
- ไม่แสดงเมนูทีละบรรทัดบนกระดาน
- ไม่มีปุ่มสลับจ่าย/ไม่จ่ายบนกระดาน
- ไม่ rebrand สี ฟอนต์ หรือหน้าตาหน้าอื่น

## 5. States and ranges

| สภาพ | ช่วงจริง | ต้องรองรับ |
|---|---|---|
| ออเดอร์ active | 0–7 (พีค 5–7) | ทั้งกระดานเห็นในหนึ่งจอ |
| ออเดอร์จบแล้ว | 40–50+/วัน | แท็บแยก การ์ด compact |
| ข้อความต่อใบ | 1–12 บับเบิล, ยาวถึง ~1,000 ตัวอักษร | แสดงเต็มทุกบับเบิล |
| รายการต่อใบ | 0–10 | สรุปจำนวน+ยอด; ไม่มีรายการต้องบอกชัด |
| สถานะการชำระเงิน | ยังไม่ชำระ / ชำระแล้ว | ป้ายบนการ์ด active |
| ใบที่ระบบจับเมนูไม่ได้ | พบบ่อย | ป้าย "จับเมนูไม่ได้" + ข้อความเต็มยังเป็นพระเอก |
| ใบสร้างเอง | ไม่มีข้อความ | ป้าย "สร้างเองจากหน้าร้าน" |

Material states: first load (Suspense), empty (แยกตามส่วน), error โหลดข้อมูล, 409 ตอนกดปุ่ม, เน็ตหลุดตอนกด, realtime refresh ระหว่างอ่าน, ไม่มีสิทธิ์ยกเลิก, ใบจบแล้วไม่มีข้อความให้อ่านบนการ์ด.

## 6. Interaction and layout

**กระดาน (`max-w-3xl`, คอลัมน์เดียวทุกขนาด)**

- ส่วน **ต้องทำ** (received, เก่าสุดก่อน) และ **กำลังส่ง** (delivering, เก่าสุดก่อน) — หัวข้อมีจำนวน; ส่วนที่ว่างแสดงข้อความสั้นในส่วนนั้น; ว่างทั้งคู่แสดง empty state ระดับกระดาน
- แท็บ **จบแล้ว** ผ่าน `?tab=done` (เฉพาะวันนี้ตาม Asia/Bangkok, ใหม่สุดก่อน, การ์ด compact: เลขที่/สถานะ/ยอด/เวลา) — ลิงก์แชร์ได้และ refresh แล้วอยู่แท็บเดิม
- การ์ด active: หัวการ์ด (เลขที่ + ป้ายสถานะ + เวลารอ relative + ป้ายจ่ายเงิน) → ข้อความเต็มทุกบับเบิล → สรุปเมนู (จำนวน + ยอด) → ปุ่มหลักเต็มความกว้าง ≥48px + ลิงก์ดูรายละเอียด
- ปุ่มหลัก: received = "พร้อมส่ง" (ไม่ confirm), delivering = "ส่งสำเร็จ" (confirm) — ระหว่าง busy ปุ่มถูก disable
- 409 หรือเน็ตหลุด: ข้อความบนการ์ดใบนั้น + refresh, ไม่เปิด modal, ไม่เลื่อน scroll
- มีออเดอร์ใหม่ระหว่างอ่าน: คง scroll (เพราะเรียงเก่าสุดก่อน ใบใหม่ต่อท้ายส่วน) + pill "มีออเดอร์ใหม่" ที่พาไปยังส่วนนั้น
- ไม่มี overflow menu บนการ์ด — ยกเลิกทำที่หน้า detail เท่านั้น

**หน้า detail (มือถือ: คอลัมน์เดียว + sticky action bar; `lg`: `max-w-5xl` สองคอลัมน์)**

- ลำดับมือถือ: header (เลขที่/สถานะ/เวลา + ทางกลับ) → ข้อความเต็ม → รายการ/ตัวแก้ไข + ยอด → การชำระเงิน → ประวัติ (พับ)
- header มีปุ่มหลัก + overflow ที่มี "ยกเลิกออเดอร์" (destructive, แยกสี)
- sticky bar ล่าง: ใบ received = [บันทึกการแก้ไข] + [พร้อมส่ง]; ใบ delivering = [ส่งสำเร็จ]; เผื่อ `safe-area-inset-bottom`; ต้องไม่ทับเนื้อหาสุดท้าย
- ใบ received/delivering เห็นทั้ง "จัดการสถานะ" และ "การชำระเงิน" เสมอ (คงบั๊กฟิกที่ commit `2795747`); delivered/cancelled เป็น read-only
- ยกเลิก: dialog ยืนยัน — received ไม่มีช่องเหตุผล, delivering ต้องกรอกเหตุผลและเห็นเฉพาะ Super Admin
- แก้ไขค้างแล้วกดปุ่มหลัก: บล็อกและถาม "บันทึกก่อน / ทิ้งการแก้ไข / ยกเลิก"
- `lg` ขึ้นไป: เนื้อหาซ้าย / actions + payment ขวา (sticky); ประวัติอยู่ใต้เนื้อหา

**Navigation**

- มือถือ: top app bar บาง (ชื่อหน้า + ผู้ใช้ + ออกจากระบบ) + bottom tabs — Staff 3 แท็บ (กระดาน/รายงาน/ถังขยะ), Super Admin 4 แท็บ (เพิ่ม "จัดการ" ที่เปิด sheet เลือกเมนู/บัญชี)
- `md` ขึ้นไป: nav ด้านบนเหมือนเดิม ไม่มี bottom tabs
- หน้า detail ไม่มี bottom tabs — มีลิงก์กลับและ sticky action bar

## 7. Constraints and open decisions

- **Next.js 16:** `searchParams` เป็น Promise และ URL data ต้องอ่านในลูกที่อยู่ใน `<Suspense>` (ห้าม await ที่ `Page` ระดับบน) — อ่าน `node_modules/next/dist/docs/` ก่อนแก้
- **Tailwind v4:** token อยู่ใน `app/globals.css` (`@theme`), คลาสกลางใน `src/ui/styles.ts` — เพิ่ม token ใหม่เฉพาะที่จำเป็น
- **ไม่มี icon library:** bottom tabs ใช้ inline SVG 4 ไอคอนที่เขียนเอง
- **Accessibility:** ปุ่ม ≥48px, `focus-visible` ชัด, `role="alert"`/`aria-live` สำหรับ error, dialog ต้องมี focus trap + Esc, ไม่สื่อสถานะด้วยสีอย่างเดียว
- **เทสต์:** เพิ่ม unit test สำหรับ pure helper (`formatWaitingTime`, `groupBoardOrders`) — UI ที่เหลือตรวจด้วย typecheck/lint/build + manual matrix
- **Open decisions:** ไม่มีในระดับดีไซน์; builder ห้ามคิดเองเรื่องชุดสถานะ ขั้นตอน confirm เพิ่มเติม การซ่อนข้อความลูกค้า หรือการเพิ่มปุ่มยกเลิกบนกระดาน

---

## Acceptance criteria (ใช้เป็นแกน Spec ของ `code-review`)

**กระดาน**

1. default แสดงเฉพาะ received + delivering เรียงเก่าสุดก่อน แยกสองส่วนพร้อมจำนวน
2. แท็บจบแล้ว = `?tab=done`, เฉพาะวันนี้ (Asia/Bangkok), การ์ด compact, ไม่มีข้อความเต็ม
3. การ์ดไม่มีชื่อลูกค้า; มีป้ายจ่ายเงินและเวลารอ relative
4. ข้อความลูกค้าแสดงครบทุกบับเบิล ไม่ clamp ไม่ ellipsis
5. สรุปเมนู = จำนวน + ยอด; `unmatched` และ "สร้างเอง" มีป้ายตามจริง
6. one-tap: received→delivering ไม่ confirm, delivering→delivered confirm
7. 409/เน็ตหลุด: ข้อความบนการ์ด + refresh, scroll คงเดิม, ไม่มี modal
8. มีออเดอร์ใหม่: scroll คงเดิม + pill
9. ใบ active ทั้งหมดต้องไม่ถูกตัดออกจากผลลัพธ์ แม้มีใบจบแล้วเกิน 50 ใบในวัน

**Detail**

10. ลำดับบล็อกตามข้อ 6; มือถือมี sticky bar; `lg` สองคอลัมน์
11. received/delivering เห็นทั้งจัดการสถานะและการชำระเงิน; delivered/cancelled read-only
12. ยกเลิกใน overflow + dialog (received ไม่มีเหตุผล, delivering ต้องมี + Super Admin)
13. แก้ไขค้าง → dialog 3 ทาง ก่อนทำ action
14. ข้อความเต็มและรายการแก้ไขยังทำงานเหมือนเดิม (version guard, history)

**Shared / ของเดิม**

15. bottom tabs มือถือ (3/4 แท็บ), `md` ขึ้นไปคง nav บน; หน้า detail ไม่มี tabs
16. ปุ่ม ≥48px, focus visible, สถานะไม่สื่อด้วยสีอย่างเดียว
17. ไม่มี dependency ใหม่; ไม่แตะ API/schema/reports/trash/admin logic

## Verification

- `npm run typecheck`, `npm run lint`, `npm run build`
- `npm test` (ยืนยันได้ว่าข้อมูล line-sim ไม่มีอะไรต้องเก็บก่อนรัน — ชุดนี้รีเซ็ต DB local)
- unit test ใหม่: `formatWaitingTime`, `groupBoardOrders`
- manual: 360×800 / 390×844 / 768×1024 / 1024×768 / 1440×900; two-tab race; realtime pill; cancel ทั้งสองสถานะ; unsaved guard ครบ 3 branch; ข้อความยาว; ใบว่าง; จ่ายแล้ว/ยังไม่จ่าย
