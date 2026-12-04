-- Ticket 05: ยืนยันออเดอร์พร้อมสำเนาราคาและราคาเริ่มต้น
--
-- หลักการ:
-- - รายการที่ร้านแก้บนใบร่างคือสิ่งที่ถูกบันทึกตอนยืนยัน (snapshot) ไม่ใช่ราคาเมนูต้นแบบ
-- - ใบที่ยังไม่มีรายการเลยได้หนึ่งรายการโดยใช้ข้อความต้นฉบับตัด 60 ตัวอักษร
-- - ราคาว่าง (null) ถูกเติมด้วยราคาเริ่มต้น = ราคาฐานต่ำสุดของเมนูที่เปิดขาย หรือ 2500 สตางค์
-- - ทุกการเขียนตรวจ version ในฟังก์ชันเดียวเพื่อกันคนสองคนทับงานกัน
--
-- เงินยังเป็นจำนวนเต็มหน่วยสตางค์

-- ร้านอาจเพิ่มรายการเองโดยยังไม่รู้ราคา จึงต้องเก็บ "ยังไม่มีราคา" ได้
-- line_total เป็น generated column จึงกลายเป็น null ตามไปด้วย
alter table public.order_items
  alter column unit_price drop not null;

-- ราคาเริ่มต้นใช้บ่อยทั้งตอนเติมรายการและตอนเติมช่องว่าง
create function public.default_order_item_price()
returns integer
language sql
stable
security definer
set search_path = public
as $$
  select coalesce(min(base_price), 2500)
  from public.menus
  where is_available;
$$;

revoke all on function public.default_order_item_price() from public;

-- แทรกรายการจาก jsonb ใช้ร่วมกันทั้งสร้าง แก้ และยืนยัน
-- ฟังก์ชันนี้ไม่ expose ผ่าน PostgREST (ไม่มี grant ให้ใคร)
create function public.insert_order_items(
  p_order_id uuid,
  p_items jsonb
)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v_item jsonb;
begin
  if p_items is null or jsonb_typeof(p_items) <> 'array' then
    return;
  end if;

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
      p_order_id,
      nullif(v_item ->> 'message_id', '')::uuid,
      nullif(v_item ->> 'menu_id', '')::uuid,
      v_item ->> 'name',
      (v_item ->> 'quantity')::integer,
      nullif(v_item ->> 'unit_price', '')::integer,
      coalesce(v_item -> 'options', '[]'::jsonb)
    );
  end loop;
end;
$$;

revoke all on function public.insert_order_items(uuid, jsonb) from public;

-- สร้างออเดอร์เองโดยไม่มีข้อความจากลูกค้า (รับทางโทรศัพท์/หน้าร้าน)
create function public.create_manual_order(
  p_customer_name text,
  p_note text,
  p_address text,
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
    address_snapshot
  )
  values (
    public.next_order_number(now()),
    'draft',
    'manual',
    nullif(btrim(coalesce(p_customer_name, '')), ''),
    nullif(btrim(coalesce(p_note, '')), ''),
    nullif(btrim(coalesce(p_address, '')), '')
  )
  returning * into v_order;

  perform public.insert_order_items(v_order.id, p_items);

  return jsonb_build_object('outcome', 'ok', 'order', to_jsonb(v_order));
end;
$$;

revoke all on function public.create_manual_order(text, text, text, jsonb)
  from public;
grant execute on function public.create_manual_order(text, text, text, jsonb)
  to service_role;

-- แก้ใบร่าง: แทนที่รายการทั้งชุดและตรวจ version ก่อน
-- การแทนที่ทั้งชุดทำให้สิ่งที่ร้านเห็นตอนกดบันทึกคือสิ่งที่เก็บจริง
create function public.update_draft_order(
  p_order_id uuid,
  p_expected_version integer,
  p_customer_name text,
  p_note text,
  p_address text,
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
         address_snapshot = nullif(btrim(coalesce(p_address, '')), ''),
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
  uuid, integer, text, text, text, jsonb
) from public;
grant execute on function public.update_draft_order(
  uuid, integer, text, text, text, jsonb
) to service_role;

-- ยืนยันใบร่าง: เติมราคาว่าง เติมรายการเริ่มต้นถ้าไม่มีรายการ แล้วเปลี่ยนสถานะ
create function public.confirm_draft_order(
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

  return jsonb_build_object('outcome', 'ok', 'order', to_jsonb(v_order));
end;
$$;

revoke all on function public.confirm_draft_order(uuid, integer) from public;
grant execute on function public.confirm_draft_order(uuid, integer)
  to service_role;
