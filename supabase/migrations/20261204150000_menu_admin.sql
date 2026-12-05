-- Ticket 06: หน้าจอจัดการเมนู กลุ่มตัวเลือก ค่าตัวเลือก และคำเรียก
--
-- หลักการ:
-- - เมนูและค่าตัวเลือกได้ priced term ของชื่อตัวเองอัตโนมัติ เพื่อให้ข้อความ
--   ถัดไปจับได้ทันทีโดยไม่ต้องเพิ่มคำเรียกแยก
-- - การเปลี่ยนชื่อย้าย term เดิมในทรานแซกชันเดียว ไม่ให้เหลือชื่อเก่าที่ค้างอยู่
-- - การลบเมนูไม่กระทบประวัติ เพราะ order_items เก็บชื่อไว้แล้วและ menu_id
--   เป็น on delete set null
-- - คำที่ normalize แล้วซ้ำกับเมนูหรือค่าตัวเลือกอื่นถูกปฏิเสธ

-- กลุ่มที่บังคับเลือกต้องเลือกอย่างน้อยหนึ่งค่า
alter table public.option_groups
  add constraint option_groups_required_min_check
  check (not is_required or min_select >= 1);

-- อัปเดตเมนูพร้อม term ของชื่อในครั้งเดียว
create function public.update_menu_with_term(
  p_menu_id uuid,
  p_name text,
  p_normalized_term text,
  p_base_price integer,
  p_is_available boolean
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_menu public.menus%rowtype;
  v_conflict text;
begin
  select * into v_menu
  from public.menus
  where id = p_menu_id
  for update;

  if v_menu.id is null then
    return jsonb_build_object('outcome', 'not_found');
  end if;

  if btrim(coalesce(p_name, '')) = ''
     or btrim(coalesce(p_normalized_term, '')) = '' then
    raise exception 'name and normalized term are required'
      using errcode = '22023';
  end if;

  if p_base_price is null or p_base_price < 0 then
    raise exception 'base price must be non-negative'
      using errcode = '22023';
  end if;

  if p_name <> v_menu.name then
    -- คำใหม่ต้องไม่ชนกับคำของเมนูอื่นหรือค่าตัวเลือกใด ๆ
    select term into v_conflict
    from public.priced_terms
    where normalized_term = p_normalized_term
      and menu_id is distinct from p_menu_id
    limit 1;

    if v_conflict is not null then
      return jsonb_build_object(
        'outcome', 'duplicate_term',
        'term', v_conflict
      );
    end if;

    -- term ที่ผูกกับชื่อเดิมของเมนูนี้ย้ายตามชื่อใหม่
    delete from public.priced_terms
    where menu_id = p_menu_id
      and term = v_menu.name;

    insert into public.priced_terms (term, normalized_term, menu_id)
    values (p_name, p_normalized_term, p_menu_id)
    on conflict (normalized_term) do nothing;
  end if;

  update public.menus
     set name = p_name,
         base_price = p_base_price,
         is_available = p_is_available,
         updated_at = now()
   where id = p_menu_id
   returning * into v_menu;

  return jsonb_build_object('outcome', 'ok', 'menu', to_jsonb(v_menu));
end;
$$;

revoke all on function public.update_menu_with_term(
  uuid, text, text, integer, boolean
) from public;
grant execute on function public.update_menu_with_term(
  uuid, text, text, integer, boolean
) to service_role;

-- เพิ่มค่าตัวเลือกพร้อม term ของชื่อในครั้งเดียว
create function public.create_option_value_with_term(
  p_option_group_id uuid,
  p_name text,
  p_normalized_term text,
  p_additional_price integer,
  p_is_active boolean
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_group_id uuid;
  v_value public.option_values%rowtype;
  v_conflict text;
begin
  select id into v_group_id
  from public.option_groups
  where id = p_option_group_id;

  if v_group_id is null then
    return jsonb_build_object('outcome', 'not_found');
  end if;

  if btrim(coalesce(p_name, '')) = ''
     or btrim(coalesce(p_normalized_term, '')) = '' then
    raise exception 'name and normalized term are required'
      using errcode = '22023';
  end if;

  if p_additional_price is null or p_additional_price < 0 then
    raise exception 'additional price must be non-negative'
      using errcode = '22023';
  end if;

  select term into v_conflict
  from public.priced_terms
  where normalized_term = p_normalized_term
  limit 1;

  if v_conflict is not null then
    return jsonb_build_object(
      'outcome', 'duplicate_term',
      'term', v_conflict
    );
  end if;

  insert into public.option_values (
    option_group_id,
    name,
    additional_price,
    is_active
  )
  values (
    p_option_group_id,
    p_name,
    p_additional_price,
    coalesce(p_is_active, true)
  )
  returning * into v_value;

  insert into public.priced_terms (term, normalized_term, option_value_id)
  values (v_value.name, p_normalized_term, v_value.id);

  return jsonb_build_object('outcome', 'ok', 'value', to_jsonb(v_value));
end;
$$;

revoke all on function public.create_option_value_with_term(
  uuid, text, text, integer, boolean
) from public;
grant execute on function public.create_option_value_with_term(
  uuid, text, text, integer, boolean
) to service_role;

-- อัปเดตค่าตัวเลือกพร้อม term ของชื่อในครั้งเดียว
create function public.update_option_value_with_term(
  p_option_value_id uuid,
  p_name text,
  p_normalized_term text,
  p_additional_price integer,
  p_is_active boolean
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_value public.option_values%rowtype;
  v_conflict text;
begin
  select * into v_value
  from public.option_values
  where id = p_option_value_id
  for update;

  if v_value.id is null then
    return jsonb_build_object('outcome', 'not_found');
  end if;

  if btrim(coalesce(p_name, '')) = ''
     or btrim(coalesce(p_normalized_term, '')) = '' then
    raise exception 'name and normalized term are required'
      using errcode = '22023';
  end if;

  if p_additional_price is null or p_additional_price < 0 then
    raise exception 'additional price must be non-negative'
      using errcode = '22023';
  end if;

  if p_name <> v_value.name then
    select term into v_conflict
    from public.priced_terms
    where normalized_term = p_normalized_term
      and option_value_id is distinct from p_option_value_id
    limit 1;

    if v_conflict is not null then
      return jsonb_build_object(
        'outcome', 'duplicate_term',
        'term', v_conflict
      );
    end if;

    delete from public.priced_terms
    where option_value_id = p_option_value_id
      and term = v_value.name;

    insert into public.priced_terms (term, normalized_term, option_value_id)
    values (p_name, p_normalized_term, p_option_value_id)
    on conflict (normalized_term) do nothing;
  end if;

  update public.option_values
     set name = p_name,
         additional_price = p_additional_price,
         is_active = coalesce(p_is_active, true),
         updated_at = now()
   where id = p_option_value_id
   returning * into v_value;

  return jsonb_build_object('outcome', 'ok', 'value', to_jsonb(v_value));
end;
$$;

revoke all on function public.update_option_value_with_term(
  uuid, text, text, integer, boolean
) from public;
grant execute on function public.update_option_value_with_term(
  uuid, text, text, integer, boolean
) to service_role;
