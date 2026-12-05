-- Phase 0: ถอดที่อยู่จัดส่งออกจากระบบทั้งหมด (ADR-0008)
--
-- ร้านรับออเดอร์หน้าร้าน/โทรศัพท์และไม่ต้องการเก็บที่อยู่จัดส่งใน v1
-- การถอดทำแบบ forward-only: drop ฟังก์ชันที่รับ p_address แล้วสร้างใหม่
-- โดยไม่มีพารามิเตอร์นี้ จากนั้น drop คอลัมน์ address_snapshot
--
-- ผลข้างเคียง: ข้อมูลที่อยู่เดิมในฐานข้อมูลจะหายถาวรเมื่อ drop คอลัมน์
-- ถ้าอนาคตกลับมาทำ delivery ให้เพิ่มคอลัมน์ใหม่เป็น snapshot ของออเดอร์

-- ฟังก์ชันเดิมอ้าง address_snapshot จึงต้อง drop ก่อนแก้คอลัมน์
drop function if exists public.create_manual_order(text, text, text, jsonb);
drop function if exists public.update_draft_order(
  uuid, integer, text, text, text, jsonb
);

alter table public.orders drop column address_snapshot;

-- สร้างออเดอร์เองโดยไม่มีข้อความจากลูกค้า (รับทางโทรศัพท์/หน้าร้าน)
create function public.create_manual_order(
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
  insert into public.orders (
    order_number,
    status,
    source,
    customer_name,
    note
  )
  values (
    public.next_order_number(now()),
    'draft',
    'manual',
    nullif(btrim(coalesce(p_customer_name, '')), ''),
    nullif(btrim(coalesce(p_note, '')), '')
  )
  returning * into v_order;

  perform public.insert_order_items(v_order.id, p_items);

  return jsonb_build_object('outcome', 'ok', 'order', to_jsonb(v_order));
end;
$$;

revoke all on function public.create_manual_order(text, text, jsonb)
  from public;
grant execute on function public.create_manual_order(text, text, jsonb)
  to service_role;

-- แก้ใบร่าง: แทนที่รายการทั้งชุดและตรวจ version ก่อน
create function public.update_draft_order(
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

  if v_order.deleted_at is not null or v_order.status <> 'draft' then
    return jsonb_build_object('outcome', 'not_draft');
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

revoke all on function public.update_draft_order(
  uuid, integer, text, text, jsonb
) from public;
grant execute on function public.update_draft_order(
  uuid, integer, text, text, jsonb
) to service_role;
