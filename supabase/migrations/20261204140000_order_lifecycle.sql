-- Ticket 07: เดินสถานะออเดอร์ ยกเลิก ดูประวัติ และกระดานเรียลไทม์
--
-- หลักการ:
-- - สถานะเดินหน้าได้ทีละขั้นเท่านั้น: received -> preparing -> delivering -> delivered
-- - ไม่มี Expired และไม่มีงานเบื้องหลังที่เปลี่ยนสถานะเอง (ADR-0007)
-- - ทุกการเปลี่ยนสถานะเก็บ from/to ผู้ทำ เวลา และเหตุผล (ถ้ามี)
-- - Staff ยกเลิกได้ถึง preparing; ที่ delivering ต้องเป็น Super Admin และต้องมีเหตุผล
-- - การยืนยัน draft -> received เป็นการเปลี่ยนสถานะเช่นกัน จึงเก็บประวัติด้วย

create table public.order_status_history (
  id uuid primary key default gen_random_uuid(),
  order_id uuid not null references public.orders (id) on delete cascade,
  from_status public.order_status not null,
  to_status public.order_status not null,
  -- null ได้เมื่อผู้ทำถูกลบภายหลัง แต่ปกติมีเสมอเมื่อเรียกผ่าน API
  changed_by uuid references public.users (id) on delete set null,
  reason text,
  changed_at timestamptz not null default now()
);

create index order_status_history_order_idx
  on public.order_status_history (order_id, changed_at);

alter table public.order_status_history enable row level security;

create policy "active app users read order status history"
  on public.order_status_history for select to authenticated
  using (public.current_app_user_active());

-- ยืนยันใบร่าง: เพิ่มผู้ทำลงประวัติ draft -> received
-- signature เดิมไม่มีผู้ทำ จึงต้อง drop ก่อนสร้างใหม่
drop function if exists public.confirm_draft_order(uuid, integer);

create function public.confirm_draft_order(
  p_order_id uuid,
  p_expected_version integer,
  p_actor_id uuid
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_order public.orders%rowtype;
  v_item_count integer;
  v_default_price integer;
  v_message_id uuid;
  v_message_body text;
  v_name text;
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

  v_default_price := public.default_order_item_price();

  select count(*) into v_item_count
  from public.order_items
  where order_id = v_order.id;

  if v_item_count = 0 then
    -- ข้อความแรกคือคำสั่งซื้อตั้งต้นของใบ ถ้าเป็นใบที่สร้างเองจะไม่มีข้อความ
    select m.id, m.body
      into v_message_id, v_message_body
    from public.messages m
    where m.order_id = v_order.id
    order by m.sent_at asc, m.received_at asc, m.id asc
    limit 1;

    v_name := left(btrim(coalesce(v_message_body, '')), 60);

    if v_name = '' then
      v_name := left(
        coalesce(nullif(btrim(v_order.customer_name), ''),
                 'ออเดอร์ ' || v_order.order_number),
        60
      );
    end if;

    insert into public.order_items (
      order_id,
      message_id,
      name,
      quantity,
      unit_price
    )
    values (v_order.id, v_message_id, v_name, 1, v_default_price);
  else
    -- รายการที่ร้านเพิ่มเองแต่ยังไม่กรอกราคา ใช้ราคาเริ่มต้นเดียวกัน
    update public.order_items
       set unit_price = v_default_price
     where order_id = v_order.id
       and unit_price is null;
  end if;

  update public.orders
     set status = 'received',
         confirmed_at = now(),
         version = version + 1,
         updated_at = now()
   where id = v_order.id
   returning * into v_order;

  insert into public.order_status_history (
    order_id,
    from_status,
    to_status,
    changed_by
  )
  values (v_order.id, 'draft', 'received', p_actor_id);

  return jsonb_build_object('outcome', 'ok', 'order', to_jsonb(v_order));
end;
$$;

revoke all on function public.confirm_draft_order(uuid, integer, uuid)
  from public;
grant execute on function public.confirm_draft_order(uuid, integer, uuid)
  to service_role;

-- เดินสถานะหรือยกเลิกใบที่ยืนยันแล้ว
create function public.transition_order_status(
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
    if v_from_status not in ('received', 'preparing', 'delivering') then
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
    (v_from_status = 'received' and p_to_status = 'preparing')
    or (v_from_status = 'preparing' and p_to_status = 'delivering')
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

revoke all on function public.transition_order_status(
  uuid, integer, public.order_status, uuid, text, text
) from public;
grant execute on function public.transition_order_status(
  uuid, integer, public.order_status, uuid, text, text
) to service_role;

-- Realtime: ให้กระดานได้รับ event เมื่อออเดอร์/รายการ/ข้อความเปลี่ยน
-- ตรวจก่อนเพิ่มเพื่อให้ migration รันซ้ำบนโปรเจกต์ที่มีตารางอยู่แล้วได้
do $$
begin
  if not exists (
    select 1 from pg_publication_tables
    where pubname = 'supabase_realtime'
      and schemaname = 'public'
      and tablename = 'orders'
  ) then
    alter publication supabase_realtime add table public.orders;
  end if;

  if not exists (
    select 1 from pg_publication_tables
    where pubname = 'supabase_realtime'
      and schemaname = 'public'
      and tablename = 'order_items'
  ) then
    alter publication supabase_realtime add table public.order_items;
  end if;

  if not exists (
    select 1 from pg_publication_tables
    where pubname = 'supabase_realtime'
      and schemaname = 'public'
      and tablename = 'messages'
  ) then
    alter publication supabase_realtime add table public.messages;
  end if;
end;
$$;
