-- Ticket 06 (บางส่วน): API เพิ่มเมนูหลายรายการพร้อมคำที่ตั้งราคา
--
-- การเพิ่มเมนูต้องเพิ่ม priced_terms ของชื่อเมนูไปพร้อมกันเสมอ
-- ไม่อย่างนั้นเมนูใหม่จะไม่ถูกจับคำจนกว่าจะมีคนเพิ่มคำเรียกแยก
--
-- ฟังก์ชันนี้ทำทั้งสองอย่างในทรานแซกชันเดียว: ถ้าคำใดซ้ำกับข้อมูลเดิม
-- ทั้งชุดจะ rollback ไม่เหลือเมนูครึ่งชุด

create function public.create_menus_with_terms(p_items jsonb)
returns table (
  id uuid,
  name text,
  base_price integer,
  is_available boolean,
  normalized_term text
)
language plpgsql
security definer
set search_path = public
as $$
declare
  v_item jsonb;
  v_menu public.menus;
  v_normalized text;
begin
  if p_items is null
     or jsonb_typeof(p_items) <> 'array'
     or jsonb_array_length(p_items) = 0 then
    raise exception 'p_items must be a non-empty JSON array'
      using errcode = '22023';
  end if;

  for v_item in select value from jsonb_array_elements(p_items)
  loop
    v_normalized := btrim(coalesce(v_item ->> 'normalized_term', ''));

    if v_normalized = '' then
      raise exception 'normalized_term is required'
        using errcode = '22023';
    end if;

    insert into public.menus (name, base_price, is_available)
    values (
      btrim(v_item ->> 'name'),
      (v_item ->> 'base_price')::integer,
      coalesce((v_item ->> 'is_available')::boolean, true)
    )
    returning * into v_menu;

    insert into public.priced_terms (term, normalized_term, menu_id)
    values (v_menu.name, v_normalized, v_menu.id);

    id := v_menu.id;
    name := v_menu.name;
    base_price := v_menu.base_price;
    is_available := v_menu.is_available;
    normalized_term := v_normalized;
    return next;
  end loop;
end;
$$;

revoke all on function public.create_menus_with_terms(jsonb) from public;
grant execute on function public.create_menus_with_terms(jsonb) to service_role;
