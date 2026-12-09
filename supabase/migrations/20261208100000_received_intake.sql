-- Ticket 02: ข้อความ LINE สร้าง Received Order ทันที ไม่มีขั้นยืนยัน
--
-- หลักการ (ADR-0010 แทน ADR-0003):
-- - ข้อความใหม่สร้างออเดอร์สถานะ received พร้อมเลขที่และรายการทันที
--   ไม่มีใบร่างและไม่มีขั้นตอนให้ร้านกดยืนยัน
-- - ข้อความจากผู้ส่งคนเดิมที่ sent_at ห่างกันไม่เกิน 10 วินาทีรวมเป็นใบเดียว
-- - ใบที่จับเมนูไม่ได้จะได้รายการ fallback จากข้อความต้นฉบับ
--   หลังหน้าต่าง 10 วินาทีปิดแล้วเท่านั้น ไม่มีรายการปลอมระหว่างทาง
-- - การปิดหน้าต่างอิงเวลาฐานข้อมูล (updated_at) ไม่ใช่ timestamp ของ LINE
--   เพื่อกันนาฬิกาของผู้ส่งคลาดเคลื่อน
-- - เงินเป็นจำนวนเต็มหน่วยสตางค์

alter table public.orders
  add column intake_finalized_at timestamptz,
  add column intake_unmatched boolean not null default false;

alter table public.order_items
  add column intake_fallback boolean not null default false;

-- หนึ่งใบมีรายการ fallback ได้ไม่เกินหนึ่งรายการ
create unique index order_items_one_fallback_idx
  on public.order_items (order_id)
  where intake_fallback;

-- ข้อความไม่ควรสร้างใบร่างอีกแล้ว ถอดฟังก์ชันเดิมออกเพื่อไม่ให้มีทางเรียกใช้
drop function if exists public.attach_message_to_draft(
  uuid, text, timestamptz, jsonb
);

-- ต่อข้อความหนึ่งแถวเข้ากับ Received Order ตามหน้าต่าง 10 วินาที
--
-- idempotent: ถ้าข้อความนี้มี order_id อยู่แล้วจะคืนใบเดิมโดยไม่เพิ่มรายการ
-- ใช้ advisory lock ต่อผู้ส่งเพื่อกันสองคำขอสร้างใบซ้อนกัน
--
-- ข้อความที่มาช้าแต่ sent_at ยังอยู่ในหน้าต่างจะต่อเข้าใบที่ปิดหน้าต่างแล้วได้
-- โดยลบ fallback เดิมทิ้งและเปิดหน้าต่างใหม่
create function public.attach_message_to_received(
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
  v_has_items boolean := false;
  v_item jsonb;
begin
  select m.order_id into v_existing_order_id
  from public.messages m
  where m.id = p_message_id;

  if v_existing_order_id is not null then
    return query select v_existing_order_id, false;
    return;
  end if;

  v_has_items :=
    p_items is not null
    and jsonb_typeof(p_items) = 'array'
    and jsonb_array_length(p_items) > 0;

  perform pg_advisory_xact_lock(
    hashtextextended(p_sender_line_user_id, 0)
  );

  select *
  into v_order
  from public.orders o
  where o.sender_line_user_id = p_sender_line_user_id
    and o.status = 'received'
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
      last_message_at,
      intake_unmatched
    )
    values (
      public.next_order_number(p_sent_at),
      'received',
      'line',
      p_sender_line_user_id,
      p_sent_at,
      not v_has_items
    )
    returning * into v_order;

    v_created := true;
  else
    update public.orders
       set last_message_at = greatest(last_message_at, p_sent_at),
           updated_at = now(),
           version = version + 1,
           intake_unmatched = case
             when v_has_items then false
             else intake_unmatched
           end,
           -- ข้อความใหม่ยังอยู่ในหน้าต่างเดิม จึงต้องเปิดให้ finalize ทำงานอีกครั้ง
           intake_finalized_at = null
     where id = v_order.id
     returning * into v_order;

    -- ข้อความใหม่ทำให้ fallback เดิมล้าสมัย (อาจมีถ้าใบนี้ปิดหน้าต่างไปแล้ว)
    -- ลบทิ้งแล้วให้ finalize รอบใหม่เติมให้อีกครั้งหลังหน้าต่างปิด
    delete from public.order_items oi
    where oi.order_id = v_order.id
      and oi.intake_fallback;
  end if;

  update public.messages
     set order_id = v_order.id
   where id = p_message_id;

  if v_has_items then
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

revoke all on function public.attach_message_to_received(
  uuid, text, timestamptz, jsonb
) from public;
grant execute on function public.attach_message_to_received(
  uuid, text, timestamptz, jsonb
) to service_role;

-- ปิดหน้าต่างรับข้อความของใบหนึ่งใบ
--
-- เรียกซ้ำได้: ถ้าปิดไปแล้วจะคืน already_finalized โดยไม่เพิ่มรายการ
-- ถ้าหน้าต่างยังไม่ปิด (p_now ก่อน updated_at + 10 วินาที) จะคืน not_due
-- เพื่อให้ผู้เรียกลองใหม่ภายหลัง
--
-- p_now รับเข้ามาเพื่อให้เทสต์จำลองเวลาได้ โดย production ใช้ now() ของฐานข้อมูล
create function public.finalize_received_intake(
  p_order_id uuid,
  p_now timestamptz default now()
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_order public.orders%rowtype;
  v_real_count integer;
  v_fallback_count integer;
  v_message_id uuid;
  v_message_body text;
  v_name text;
  v_fallback_created boolean := false;
begin
  select * into v_order
  from public.orders
  where id = p_order_id
  for update;

  if v_order.id is null or v_order.deleted_at is not null then
    return jsonb_build_object(
      'outcome', 'not_found',
      'fallback_created', false
    );
  end if;

  if v_order.status not in (
    'received', 'preparing', 'delivering', 'delivered'
  ) then
    return jsonb_build_object(
      'outcome', 'skipped',
      'fallback_created', false
    );
  end if;

  if v_order.intake_finalized_at is not null then
    return jsonb_build_object(
      'outcome', 'already_finalized',
      'fallback_created', false
    );
  end if;

  if p_now < v_order.updated_at + interval '10 seconds' then
    return jsonb_build_object(
      'outcome', 'not_due',
      'fallback_created', false
    );
  end if;

  select
    count(*) filter (where not intake_fallback),
    count(*) filter (where intake_fallback)
  into v_real_count, v_fallback_count
  from public.order_items
  where order_id = v_order.id;

  if v_real_count = 0 and v_fallback_count = 0 then
    -- ข้อความแรกคือคำสั่งซื้อตั้งต้นของใบ
    select m.id, m.body
      into v_message_id, v_message_body
    from public.messages m
    where m.order_id = v_order.id
    order by m.sent_at asc, m.received_at asc, m.id asc
    limit 1;

    v_name := left(btrim(coalesce(v_message_body, '')), 60);

    if v_name = '' then
      v_name := left(
        coalesce(
          nullif(btrim(v_order.customer_name), ''),
          'ออเดอร์ ' || v_order.order_number
        ),
        60
      );
    end if;

    insert into public.order_items (
      order_id,
      message_id,
      name,
      quantity,
      unit_price,
      intake_fallback
    )
    values (
      v_order.id,
      v_message_id,
      v_name,
      1,
      public.default_order_item_price(),
      true
    );

    v_fallback_created := true;
  end if;

  update public.orders
     set intake_finalized_at = p_now,
         intake_unmatched = (v_real_count = 0)
   where id = v_order.id;

  return jsonb_build_object(
    'outcome', 'ok',
    'fallback_created', v_fallback_created
  );
end;
$$;

revoke all on function public.finalize_received_intake(uuid, timestamptz)
  from public;
grant execute on function public.finalize_received_intake(uuid, timestamptz)
  to service_role;

-- สร้างออเดอร์เองโดยไม่มีข้อความจากลูกค้า (รับทางโทรศัพท์/หน้าร้าน)
-- ตอนนี้เกิดเป็น received ทันทีและปิดหน้าต่าง intake แล้ว
create or replace function public.create_manual_order(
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
    note,
    intake_finalized_at,
    intake_unmatched
  )
  values (
    public.next_order_number(now()),
    'received',
    'manual',
    nullif(btrim(coalesce(p_customer_name, '')), ''),
    nullif(btrim(coalesce(p_note, '')), ''),
    now(),
    false
  )
  returning * into v_order;

  perform public.insert_order_items(v_order.id, p_items);

  if not exists (
    select 1 from public.order_items where order_id = v_order.id
  ) then
    insert into public.order_items (
      order_id,
      name,
      quantity,
      unit_price,
      intake_fallback
    )
    values (
      v_order.id,
      left('ออเดอร์ ' || v_order.order_number, 60),
      1,
      public.default_order_item_price(),
      true
    );
  end if;

  return jsonb_build_object('outcome', 'ok', 'order', to_jsonb(v_order));
end;
$$;

revoke all on function public.create_manual_order(text, text, jsonb)
  from public;
grant execute on function public.create_manual_order(text, text, jsonb)
  to service_role;
