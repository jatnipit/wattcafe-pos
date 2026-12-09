-- Ticket 03: วงจรออเดอร์ใหม่ Received → Delivering → Delivered
--
-- หลักการ:
-- - ออเดอร์เริ่มที่ received แล้วเดินหน้าเป็น delivering และ delivered ตามลำดับ
--   ไม่มีขั้น preparing อีกต่อไป (enum เดิมยังอยู่เพื่อรอ ticket 05 ทำ contract)
-- - ข้ามหรือย้อนสถานะไม่ได้ ทุกกรณีที่ไม่ใช่เส้นทางที่กำหนดตอบ invalid_transition
-- - Staff ยกเลิกได้ที่ received และเหตุผลจะเป็น null ก็ได้
-- - ที่ delivering ต้องเป็น Super Admin และต้องมีเหตุผล
-- - ทุก transition ที่สำเร็จเขียน order_status_history (จาก/ไป/ผู้ทำ/เวลา/เหตุผล)
-- - delivered และ cancelled เป็นสถานะปลายทาง เปลี่ยนต่อไม่ได้
--
-- create or replace รักษา signature และสิทธิ์เดิมของฟังก์ชันไว้

create or replace function public.transition_order_status(
  p_order_id uuid,
  p_expected_version integer,
  p_to_status public.order_status,
  p_actor_id uuid,
  p_actor_role text,
  p_reason text
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_order public.orders%rowtype;
  v_from_status public.order_status;
  v_reason text;
begin
  select * into v_order
  from public.orders
  where id = p_order_id
  for update;

  if v_order.id is null or v_order.deleted_at is not null then
    return jsonb_build_object('outcome', 'not_found');
  end if;

  if v_order.version <> p_expected_version then
    return jsonb_build_object('outcome', 'version_conflict');
  end if;

  v_from_status := v_order.status;
  v_reason := nullif(btrim(coalesce(p_reason, '')), '');

  if p_to_status = 'cancelled' then
    -- ยกเลิกได้เฉพาะก่อนส่งถึงมือลูกค้า; delivered/cancelled เป็นปลายทาง
    if v_from_status not in ('received', 'delivering') then
      return jsonb_build_object('outcome', 'invalid_transition');
    end if;

    -- หลังเริ่มส่งแล้ว Staff ยกเลิกไม่ได้ ต้องให้ Super Admin พร้อมเหตุผล
    if v_from_status = 'delivering' then
      if p_actor_role <> 'super_admin' then
        return jsonb_build_object('outcome', 'forbidden');
      end if;

      if v_reason is null then
        return jsonb_build_object('outcome', 'reason_required');
      end if;
    end if;
  elsif not (
    (v_from_status = 'received' and p_to_status = 'delivering')
    or (v_from_status = 'delivering' and p_to_status = 'delivered')
  ) then
    return jsonb_build_object('outcome', 'invalid_transition');
  end if;

  update public.orders
     set status = p_to_status,
         delivered_at = case
           when p_to_status = 'delivered' then now()
           else delivered_at
         end,
         cancelled_at = case
           when p_to_status = 'cancelled' then now()
           else cancelled_at
         end,
         cancelled_reason = case
           when p_to_status = 'cancelled' then v_reason
           else cancelled_reason
         end,
         version = version + 1,
         updated_at = now()
   where id = v_order.id
   returning * into v_order;

  insert into public.order_status_history (
    order_id,
    from_status,
    to_status,
    changed_by,
    reason
  )
  values (
    v_order.id,
    v_from_status,
    p_to_status,
    p_actor_id,
    v_reason
  );

  return jsonb_build_object('outcome', 'ok', 'order', to_jsonb(v_order));
end;
$$;

-- create or replace คงสิทธิ์เดิมไว้ แต่ประกาศซ้ำให้เห็นชัดว่าใครเรียกได้
revoke all on function public.transition_order_status(
  uuid, integer, public.order_status, uuid, text, text
) from public;
grant execute on function public.transition_order_status(
  uuid, integer, public.order_status, uuid, text, text
) to service_role;
