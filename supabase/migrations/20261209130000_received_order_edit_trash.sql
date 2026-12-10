-- Ticket 04: แก้ไข/ลบเข้า Trash/กู้คืน บนสถานะ Received
--
-- หลักการ:
-- - แก้ไขได้เฉพาะใบที่ยังไม่เริ่มส่ง: received (และ draft เดิมที่รอ ticket 05 ย้ายข้อมูล)
-- - ลบเข้า Trash ได้เฉพาะใบที่ยังไม่เริ่มส่งเช่นกัน ใบ Delivering/Delivered/Cancelled
--   ต้องใช้การยกเลิกเพื่อให้ประวัติตรวจย้อนหลังได้
-- - กู้คืนได้เฉพาะใบที่อยู่ใน Trash และมีสถานะที่ยังไม่เริ่มส่ง
-- - ทุกการเขียนตรวจ version ก่อนเพื่อไม่ให้คนที่ถือข้อมูลเก่าทับงานคนอื่น
--
-- ชื่อ RPC เป็นกลางและใช้ต่อได้หลัง ticket 05 ถอด draft/preparing ออกแล้ว

drop function if exists public.update_draft_order(
  uuid, integer, text, text, text, jsonb
);
drop function if exists public.update_draft_order(
  uuid, integer, text, text, jsonb
);
drop function if exists public.delete_draft_order(uuid, integer);
drop function if exists public.restore_draft_order(uuid);

-- แทนที่ข้อมูลหัวใบและรายการทั้งชุดสำหรับใบที่ยังไม่เริ่มส่ง
create function public.update_editable_order(
  p_order_id uuid,
  p_expected_version integer,
  p_customer_name text,
  p_note text,
  p_items jsonb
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

  if v_order.id is null then
    return jsonb_build_object('outcome', 'not_found');
  end if;

  if v_order.deleted_at is not null
     or v_order.status not in ('draft', 'received') then
    return jsonb_build_object('outcome', 'not_editable');
  end if;

  if v_order.version <> p_expected_version then
    return jsonb_build_object('outcome', 'version_conflict');
  end if;

  update public.orders
     set customer_name = nullif(btrim(coalesce(p_customer_name, '')), ''),
         note = nullif(btrim(coalesce(p_note, '')), ''),
         version = version + 1,
         updated_at = now()
   where id = v_order.id
   returning * into v_order;

  delete from public.order_items where order_id = v_order.id;
  perform public.insert_order_items(v_order.id, p_items);

  return jsonb_build_object('outcome', 'ok', 'order', to_jsonb(v_order));
end;
$$;

revoke all on function public.update_editable_order(
  uuid, integer, text, text, jsonb
) from public;
grant execute on function public.update_editable_order(
  uuid, integer, text, text, jsonb
) to service_role;

-- ย้ายใบที่ยังไม่เริ่มส่งเข้าถังขยะ ตรวจ version ก่อนเช่นเดียวกับการแก้ไข
create function public.move_order_to_trash(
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

  if v_order.status not in ('draft', 'received') then
    return jsonb_build_object('outcome', 'not_deletable');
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

revoke all on function public.move_order_to_trash(uuid, integer) from public;
grant execute on function public.move_order_to_trash(uuid, integer)
  to service_role;

-- กู้คืนใบจากถังขยะ สถานะและรายการเดิมยังอยู่ครบเพราะไม่ได้ลบอะไรจริง
create function public.restore_trashed_order(p_order_id uuid)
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

  -- ตรวจซ้ำเพื่อกันข้อมูลที่ถูกแก้เองในฐานข้อมูล: กู้คืนได้เฉพาะใบที่ยังไม่เริ่มส่ง
  if v_order.status not in ('draft', 'received') then
    return jsonb_build_object('outcome', 'not_restorable');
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

revoke all on function public.restore_trashed_order(uuid) from public;
grant execute on function public.restore_trashed_order(uuid)
  to service_role;
