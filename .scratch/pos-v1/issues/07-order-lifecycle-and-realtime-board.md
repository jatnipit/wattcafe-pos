# 07: เดินสถานะออเดอร์ ยกเลิก ดูประวัติ และกระดานเรียลไทม์

**What to build:** ร้านไล่ออเดอร์จากรับแล้วถึงจัดส่งสำเร็จ ยกเลิกตามกติกา และเห็นกระดานอัปเดตเองขณะยืนอยู่หน้าเคาน์เตอร์ โดยทุกการเปลี่ยนสถานะมีร่องรอยว่าใครทำเมื่อไร และไม่มีสถานะใดถูกเปลี่ยนโดยระบบเอง

**Blocked by:** 05 — ยืนยันออเดอร์พร้อมสำเนาราคาและราคาเริ่มต้น

**Status:** done

- [x] Received → Preparing → Delivering → Delivered ทำงานตามลำดับ; ข้ามหรือย้อนได้ 409
- [x] Staff ยกเลิกได้ถึง Preparing; ที่ Delivering ต้องเป็น Super Admin และต้องมีเหตุผล (ไม่มี → 422)
- [x] ทุกการเปลี่ยนสถานะบันทึกสถานะก่อน–หลัง ผู้ทำ และเวลา
- [x] กระดานแสดงออเดอร์ใหม่หรือสถานะใหม่ภายใน 5 วินาที และยังทำงานได้เมื่อ realtime หลุด (poll 30 วินาที)
- [x] Delivered และ Cancelled เปลี่ยนสถานะต่อไม่ได้
- [x] ไม่มีสถานะ Expired และไม่มีงานเบื้องหลังที่เปลี่ยนสถานะออเดอร์ให้เอง
- [x] ใบร่างที่ยังไม่ยืนยันค้างอยู่บนกระดานจนร้านยืนยันหรือลบเอง หรือถูกล้างเมื่อครบ 45 วัน (ticket 12)

## Comments

**2026-11-23 — ตัด Expired ตาม ADR-0007**

เงื่อนไขเดิม "เกิน 24 ชั่วโมงกลายเป็น Expired" ถูกตัดออก เพราะร้านใช้ LINE เป็นหลักและอาจไม่เปิดหน้าเว็บหลายวัน การเปลี่ยนสถานะเองจะทำให้ร้านเห็นใบที่ตนเองยังไม่เคยตรวจในสภาพที่ถูกตัดสินไปแล้ว

การจัดการใบร่างที่ไม่ได้ใช้เหลือสองทาง: ร้านกดลบเอง (ย้ายเข้าถังขยะ กู้คืนได้ — ticket 05b) หรือครบ 45 วันแล้วถูกล้างพร้อมข้อความดิบโดยไม่เปลี่ยนสถานะก่อนถึงตอนนั้น

**2026-12-04 — ลงมือทำแล้ว**

- migration `20261204140000_order_lifecycle.sql`
  - `order_status_history` เก็บ `from_status`, `to_status`, `changed_by`, `reason`, `changed_at` และ RLS อ่านอย่างเดียวสำหรับผู้ใช้ที่ active
  - `confirm_draft_order(order_id, expected_version, actor)` เขียนประวัติ `draft → received` พร้อมผู้ทำ (signature เดิมถูก drop)
  - `transition_order_status(order_id, expected_version, to_status, actor, actor_role, reason)` ตรวจ version + กติกาสถานะ + บทบาทแล้วเขียนในทรานแซกชันเดียว
    - เดินหน้าได้ทีละขั้นเท่านั้น; ข้าม/ย้อน/Delivered/Cancelled → `invalid_transition`
    - Staff ยกเลิกได้ถึง `preparing`; `delivering` ต้อง `super_admin` (`forbidden`) และมี `reason` (`reason_required`)
    - ตั้ง `delivered_at` / `cancelled_at` / `cancelled_reason` ตามปลายทาง
  - เพิ่ม `orders`, `order_items`, `messages` เข้า publication `supabase_realtime` แบบกันซ้ำ
- `src/orders/service.ts` — `transitionOrder`, `OrderActor`, error ใหม่ (`invalid_transition`, `forbidden`, `reason_required`), `confirmDraftOrder` รับ actor, `SavedOrder` มีฟิลด์ delivered/cancelled
- API `POST /api/orders/:id/transition` — body `{ version, status, reason? }`; actor/role มาจาก session เท่านั้น; map error เป็น 422/404/409/403
- `src/orders/queries.ts` — `getOrderForEdit` คืน `history` พร้อมชื่อผู้ทำ (join ด้วย id ชุดเดียว) และฟิลด์ delivered/cancelled
- UI
  - `app/orders/[id]/order-actions.tsx` — ปุ่มเดินสถานะทีละขั้น, ยกเลิกพร้อมเหตุผล (Delivering บังคับกรอก), แสดงข้อความ terminal
  - หน้า `/orders/[id]` — แสดงเวลา confirmed/delivered/cancelled, เหตุผลยกเลิก และประวัติสถานะ
  - `app/board-realtime.tsx` — subscribe `orders`/`order_items`/`messages` แล้ว `router.refresh()`, debounce 300ms, และ poll ทุก 30 วินาทีเสมอเป็น fallback; refresh เมื่อแท็บกลับมา visible
- เทสต์ `tests/order-status.test.ts` 12 เคส ครอบทุก acceptance criteria
  - realtime test ต้องรอ pipeline ของ Supabase Realtime ให้เชื่อมฐานข้อมูลหลัง `db reset` (container รีสตาร์ตแล้ว tenant ใช้เวลาได้ถึง ~40 วินาที) โดยยิง update ที่ไม่กระทบข้อมูลธุรกิจซ้ำจนได้ event แรก แล้วจึงยืนยันว่าการเปลี่ยนสถานะจริงมาถึงภายใน 5 วินาที
- `npm test` 301 passed · `npm run typecheck` · `npm run lint` · `npm run build` ผ่าน
