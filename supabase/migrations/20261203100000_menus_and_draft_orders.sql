-- Ticket 04: เมนู คำที่ตั้งราคา และออเดอร์ร่าง
--
-- หลักการ (ADR-0003, ADR-0006):
-- - ทุกข้อความที่เข้ามาถูกบันทึกและต่อเข้า Draft Order เสมอ ไม่คัดกรอง
-- - ข้อความจากผู้ส่งคนเดิมที่ timestamp ห่างจากข้อความล่าสุดไม่เกิน 10 วินาที
--   ต่อเข้าใบเดิม; เกินกว่านั้นหรือไม่มีใบเปิดอยู่สร้างใบใหม่
-- - ราคาที่จับได้เป็นเพียงข้อเสนอให้ร้านตรวจ ไม่ใช่การยืนยัน
-- - เงินเก็บเป็นจำนวนเต็มหน่วยสตางค์

create type public.order_status as enum (
  'draft',
  'received',
  'preparing',
  'delivering',
  'delivered',
  'cancelled'
);

create type public.order_source as enum ('line', 'manual');

create table public.menus (
  id uuid primary key default gen_random_uuid(),
  name text not null check (length(btrim(name)) > 0),
  base_price integer not null check (base_price >= 0),
  is_available boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table public.option_groups (
  id uuid primary key default gen_random_uuid(),
  name text not null check (length(btrim(name)) > 0),
  is_required boolean not null default false,
  min_select integer not null default 0 check (min_select >= 0),
  max_select integer not null default 1 check (max_select >= min_select),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table public.option_values (
  id uuid primary key default gen_random_uuid(),
  option_group_id uuid not null
    references public.option_groups (id) on delete cascade,
  name text not null check (length(btrim(name)) > 0),
  additional_price integer not null default 0 check (additional_price >= 0),
  is_active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table public.menu_option_groups (
  menu_id uuid not null references public.menus (id) on delete cascade,
  option_group_id uuid not null
    references public.option_groups (id) on delete cascade,
  price_override integer check (price_override is null or price_override >= 0),
  primary key (menu_id, option_group_id)
);

-- คำที่ร้านผูกไว้กับเมนูหรือค่าตัวเลือกหนึ่งอย่างใด (ต้องมีอย่างเดียว)
-- normalized_term คือรูปที่ใช้จับคู่จริงหลังตัดช่องว่าง/ตัวพิมพ์/คำลงท้าย
create table public.priced_terms (
  id uuid primary key default gen_random_uuid(),
  term text not null check (length(btrim(term)) > 0),
  normalized_term text not null unique,
  menu_id uuid references public.menus (id) on delete cascade,
  option_value_id uuid
    references public.option_values (id) on delete cascade,
  created_at timestamptz not null default now(),
  check ((menu_id is not null) <> (option_value_id is not null))
);

create index priced_terms_menu_idx on public.priced_terms (menu_id);
create index priced_terms_option_value_idx on public.priced_terms (option_value_id);

create table public.orders (
  id uuid primary key default gen_random_uuid(),
  -- รูปแบบ YYMMDD-NNN ต่อวันตามเวลา Asia/Bangkok
  order_number text not null unique,
  status public.order_status not null default 'draft',
  source public.order_source not null default 'line',
  -- ใช้ตรวจการแก้ไขพร้อมกัน (ticket 05)
  version integer not null default 1,
  -- ผู้ส่ง LINE ที่ทำให้เกิดใบนี้ ใช้จับคู่หน้าต่าง 10 วินาที
  sender_line_user_id text,
  customer_name text,
  note text,
  address_snapshot text,
  -- เวลาส่งของข้อความล่าสุดที่ต่อเข้าใบ ใช้คำนวณหน้าต่าง 10 วินาที
  last_message_at timestamptz,
  confirmed_at timestamptz,
  delivered_at timestamptz,
  cancelled_at timestamptz,
  cancelled_reason text,
  -- null = ไม่อยู่ในถังขยะ (ticket 05b)
  deleted_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index orders_status_last_message_idx
  on public.orders (status, last_message_at desc);
create index orders_sender_idx on public.orders (sender_line_user_id);

create table public.order_items (
  id uuid primary key default gen_random_uuid(),
  order_id uuid not null references public.orders (id) on delete cascade,
  -- เก็บข้อความต้นทางไว้ดูช่วง 45 วันแรก (ticket 05)
  message_id uuid references public.messages (id) on delete set null,
  menu_id uuid references public.menus (id) on delete set null,
  -- สำเนาชื่อ ณ เวลาที่ระบบสร้างรายการ
  name text not null check (length(btrim(name)) > 0),
  quantity integer not null check (quantity > 0),
  unit_price integer not null check (unit_price >= 0),
  line_total integer generated always as (quantity * unit_price) stored,
  options_snapshot jsonb not null default '[]'::jsonb,
  created_at timestamptz not null default now()
);

create index order_items_order_idx on public.order_items (order_id);

alter table public.messages
  add column order_id uuid references public.orders (id) on delete set null;
create index messages_order_id_idx on public.messages (order_id);

-- ตัวนับเลขที่ออเดอร์รายวัน (Bangkok) เพื่อกันชนเมื่อสร้างพร้อมกัน
create table public.order_counters (
  order_date date primary key,
  last_number integer not null default 0
);

create function public.next_order_number(p_at timestamptz)
returns text
language plpgsql
security definer
set search_path = public
as $$
declare
  v_date date := (p_at at time zone 'Asia/Bangkok')::date;
  v_seq integer;
begin
  insert into public.order_counters (order_date, last_number)
  values (v_date, 1)
  on conflict (order_date)
    do update set last_number = public.order_counters.last_number + 1
  returning last_number into v_seq;

  return to_char(v_date, 'YYMMDD') || '-' || lpad(v_seq::text, 3, '0');
end;
$$;

revoke all on function public.next_order_number(timestamptz) from public;

-- ต่อข้อความหนึ่งแถวเข้ากับ Draft Order ตามหน้าต่าง 10 วินาที
--
-- idempotent: ถ้าข้อความนี้มี order_id อยู่แล้วจะคืนใบเดิมโดยไม่เพิ่มรายการ
-- ใช้ advisory lock ต่อผู้ส่งเพื่อกันสองคำขอสร้างใบซ้อนกัน
create function public.attach_message_to_draft(
  p_message_id uuid,
  p_sender_line_user_id text,
  p_sent_at timestamptz,
  p_items jsonb
)
returns table (order_id uuid, created boolean)
language plpgsql
security definer
set search_path = public
as $$
declare
  v_existing_order_id uuid;
  v_order public.orders;
  v_created boolean := false;
  v_item jsonb;
begin
  select m.order_id into v_existing_order_id
  from public.messages m
  where m.id = p_message_id;

  if v_existing_order_id is not null then
    return query select v_existing_order_id, false;
    return;
  end if;

  perform pg_advisory_xact_lock(
    hashtextextended(p_sender_line_user_id, 0)
  );

  select *
  into v_order
  from public.orders o
  where o.sender_line_user_id = p_sender_line_user_id
    and o.status = 'draft'
    and o.deleted_at is null
    and o.last_message_at is not null
    and abs(extract(epoch from (p_sent_at - o.last_message_at))) <= 10
  order by o.last_message_at desc
  limit 1
  for update;

  if v_order.id is null then
    insert into public.orders (
      order_number,
      status,
      source,
      sender_line_user_id,
      last_message_at
    )
    values (
      public.next_order_number(p_sent_at),
      'draft',
      'line',
      p_sender_line_user_id,
      p_sent_at
    )
    returning * into v_order;

    v_created := true;
  else
    update public.orders
       set last_message_at = greatest(last_message_at, p_sent_at),
           updated_at = now(),
           version = version + 1
     where id = v_order.id;
  end if;

  update public.messages
     set order_id = v_order.id
   where id = p_message_id;

  if p_items is not null and jsonb_typeof(p_items) = 'array' then
    for v_item in select * from jsonb_array_elements(p_items)
    loop
      insert into public.order_items (
        order_id,
        message_id,
        menu_id,
        name,
        quantity,
        unit_price,
        options_snapshot
      )
      values (
        v_order.id,
        p_message_id,
        nullif(v_item ->> 'menu_id', '')::uuid,
        v_item ->> 'name',
        (v_item ->> 'quantity')::integer,
        (v_item ->> 'unit_price')::integer,
        coalesce(v_item -> 'options', '[]'::jsonb)
      );
    end loop;
  end if;

  return query select v_order.id, v_created;
end;
$$;

revoke all on function public.attach_message_to_draft(
  uuid, text, timestamptz, jsonb
) from public;
grant execute on function public.attach_message_to_draft(
  uuid, text, timestamptz, jsonb
) to service_role;

-- คืน message id ของ event เดิมด้วย เพื่อให้คำขอที่ล้มหลัง insert (ก่อนต่อ draft)
-- กลับมาเติม draft ได้เมื่อ LINE ส่งซ้ำ
create or replace function public.record_incoming_message(
  p_webhook_event_id text,
  p_event_type text,
  p_sender_line_user_id text,
  p_body text,
  p_sent_at timestamptz
)
returns table (status text, message_id uuid)
language plpgsql
security definer
set search_path = public
as $$
declare
  v_message_id uuid;
begin
  insert into public.webhook_events (webhook_event_id, event_type)
  values (p_webhook_event_id, p_event_type)
  on conflict (webhook_event_id) do nothing;

  if not found then
    select m.id into v_message_id
    from public.messages m
    where m.webhook_event_id = p_webhook_event_id;

    return query select 'duplicate'::text, v_message_id;
    return;
  end if;

  insert into public.messages (webhook_event_id, sender_line_user_id, body, sent_at)
  values (p_webhook_event_id, p_sender_line_user_id, p_body, p_sent_at)
  returning id into v_message_id;

  return query select 'recorded'::text, v_message_id;
end;
$$;

revoke all on function public.record_incoming_message(
  text, text, text, text, timestamptz
) from public;

grant execute on function public.record_incoming_message(
  text, text, text, text, timestamptz
) to service_role;

-- RLS: อ่านได้เฉพาะบัญชีที่ยัง active (เขียนผ่าน service_role เท่านั้น)
alter table public.menus enable row level security;
alter table public.option_groups enable row level security;
alter table public.option_values enable row level security;
alter table public.menu_option_groups enable row level security;
alter table public.priced_terms enable row level security;
alter table public.orders enable row level security;
alter table public.order_items enable row level security;
alter table public.order_counters enable row level security;

create policy "active app users read menus"
  on public.menus for select to authenticated
  using (public.current_app_user_active());

create policy "active app users read option groups"
  on public.option_groups for select to authenticated
  using (public.current_app_user_active());

create policy "active app users read option values"
  on public.option_values for select to authenticated
  using (public.current_app_user_active());

create policy "active app users read menu option groups"
  on public.menu_option_groups for select to authenticated
  using (public.current_app_user_active());

create policy "active app users read priced terms"
  on public.priced_terms for select to authenticated
  using (public.current_app_user_active());

create policy "active app users read orders"
  on public.orders for select to authenticated
  using (public.current_app_user_active());

create policy "active app users read order items"
  on public.order_items for select to authenticated
  using (public.current_app_user_active());

-- ข้อมูลเริ่มต้นชั่วคราวก่อนมีหน้าจัดการเมนู (ticket 06)
-- ราคาเป็นหน่วยสตางค์และเป็นเพียงค่าตั้งต้นให้ร้านแก้ภายหลัง
insert into public.menus (name, base_price)
select v.name, v.base_price
from (
  values
    ('โกโก้', 3500),
    ('ชาไทย', 3000),
    ('ชาเขียว', 3000),
    ('กาแฟ', 3000)
) as v(name, base_price)
where not exists (select 1 from public.menus);

insert into public.option_groups (name, is_required, min_select, max_select)
select 'รูปแบบ', false, 0, 1
where not exists (select 1 from public.option_groups);

insert into public.option_values (option_group_id, name, additional_price)
select g.id, v.name, v.price
from public.option_groups g
cross join (
  values ('ปั่น', 500), ('เย็น', 0), ('ร้อน', 0)
) as v(name, price)
where g.name = 'รูปแบบ'
  and not exists (select 1 from public.option_values);

insert into public.menu_option_groups (menu_id, option_group_id)
select m.id, g.id
from public.menus m
cross join public.option_groups g
where g.name = 'รูปแบบ'
on conflict do nothing;

insert into public.priced_terms (term, normalized_term, menu_id)
select m.name, lower(m.name), m.id
from public.menus m
where not exists (
  select 1 from public.priced_terms pt where pt.menu_id is not null
);

insert into public.priced_terms (term, normalized_term, option_value_id)
select v.name, lower(v.name), v.id
from public.option_values v
where not exists (
  select 1 from public.priced_terms pt where pt.option_value_id is not null
);

-- ข้อความที่เข้ามาก่อน ticket 04 ยังไม่มีใบร่าง
-- สร้างใบร่างว่างให้ตามหน้าต่าง 10 วินาทีเดียวกัน เพื่อไม่ให้ข้อความเดิมหายจากกระดาน
do $$
declare
  r record;
  v_order public.orders;
begin
  for r in
    select id, sender_line_user_id, sent_at
    from public.messages
    where order_id is null
    order by sender_line_user_id, sent_at, id
  loop
    select * into v_order
    from public.orders o
    where o.sender_line_user_id = r.sender_line_user_id
      and o.status = 'draft'
      and o.deleted_at is null
      and o.last_message_at is not null
      and abs(extract(epoch from (r.sent_at - o.last_message_at))) <= 10
    order by o.last_message_at desc
    limit 1;

    if v_order.id is null then
      insert into public.orders (
        order_number,
        status,
        source,
        sender_line_user_id,
        last_message_at
      )
      values (
        public.next_order_number(r.sent_at),
        'draft',
        'line',
        r.sender_line_user_id,
        r.sent_at
      )
      returning * into v_order;
    else
      update public.orders
         set last_message_at = greatest(last_message_at, r.sent_at),
             updated_at = now(),
             version = version + 1
       where id = v_order.id;
    end if;

    update public.messages
       set order_id = v_order.id
     where id = r.id;
  end loop;
end;
$$;
