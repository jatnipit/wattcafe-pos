-- Ticket 05b: ถังขยะของออเดอร์ร่างและการกู้คืน
--
-- หลักการ (ADR-0007):
-- - การลบของร้านคือการย้ายเข้าถังขยะ ไม่ใช่ลบจริง ใบยังกู้คืนได้จนถึงรอบล้างถัดไป
-- - ออเดอร์ที่ยืนยันแล้วลบไม่ได้ ต้องใช้การยกเลิกเพื่อให้ประวัติและยอดขายตรวจย้อนหลังได้
-- - ใบในถังขยะไม่ถูกนับบนกระดาน ไม่ถูกนับยอดขาย และไม่ถูกรวมกับข้อความใหม่
--   เพราะ webhook มองหาเฉพาะใบที่ deleted_at is null อยู่แล้ว
--
-- รอบล้างจริงเป็นงานของ ticket 12 ซึ่งลบใบที่ deleted_at ก่อนเริ่มวันนั้น (Asia/Bangkok)
-- หน้านี้จึงแสดงเฉพาะเวลาที่ใบจะเริ่มมีสิทธิ์ถูกล้าง ไม่ได้ลบทันที

create index orders_deleted_at_idx
  on public.orders (deleted_at)
  where deleted_at is not null;

-- ย้ายใบร่างเข้าถังขยะ ตรวจ version ก่อนเพื่อไม่ให้ทับงานที่คนอื่นเพิ่งบันทึก
create function public.delete_draft_order(
  p_order_id uuid,
  p_expected_version integer
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_order public.orders%rowtype;
begin
  select * into v_order
  from public.orders
  where id = p_order_id
  for update;

  -- ใบที่ถูกล้างถาวรไปแล้วหรือไม่เคยมีอยู่ ถือว่าไม่พบ
  if v_order.id is null or v_order.deleted_at is not null then
    return jsonb_build_object('outcome', 'not_found');
  end if;

  if v_order.status <> 'draft' then
    return jsonb_build_object('outcome', 'not_draft');
  end if;

  if v_order.version <> p_expected_version then
    return jsonb_build_object('outcome', 'version_conflict');
  end if;

  update public.orders
     set deleted_at = now(),
         version = version + 1,
         updated_at = now()
   where id = v_order.id
   returning * into v_order;

  return jsonb_build_object('outcome', 'ok', 'order', to_jsonb(v_order));
end;
$$;

revoke all on function public.delete_draft_order(uuid, integer) from public;
grant execute on function public.delete_draft_order(uuid, integer)
  to service_role;

-- กู้คืนใบจากถังขยะ สถานะและรายการเดิมยังอยู่ครบเพราะไม่ได้ลบอะไรจริง
create function public.restore_draft_order(p_order_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_order public.orders%rowtype;
begin
  select * into v_order
  from public.orders
  where id = p_order_id
  for update;

  if v_order.id is null then
    return jsonb_build_object('outcome', 'not_found');
  end if;

  if v_order.deleted_at is null then
    return jsonb_build_object('outcome', 'not_deleted');
  end if;

  -- ใบที่ลบได้มีเฉพาะใบร่าง แต่ตรวจซ้ำเพื่อกันข้อมูลที่ถูกแก้เองในฐานข้อมูล
  if v_order.status <> 'draft' then
    return jsonb_build_object('outcome', 'not_draft');
  end if;

  update public.orders
     set deleted_at = null,
         version = version + 1,
         updated_at = now()
   where id = v_order.id
   returning * into v_order;

  return jsonb_build_object('outcome', 'ok', 'order', to_jsonb(v_order));
end;
$$;

revoke all on function public.restore_draft_order(uuid) from public;
grant execute on function public.restore_draft_order(uuid)
  to service_role;
