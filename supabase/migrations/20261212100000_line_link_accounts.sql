-- Ticket 06: ผูก LINE กับบัญชี Staff และตอบกลับด้วย reply token เท่านั้น
--
-- หลักการ (ADR-0009 แทน ADR-0002 และแก้ ADR-0006):
-- - หนึ่งบัญชี Staff มี LINE ได้หนึ่งบัญชี และหนึ่ง LINE ผูกได้หนึ่งบัญชี
-- - รหัสผูก 6 หลัก อายุ 10 นาที ใช้ครั้งเดียว รหัสเก่าที่ยังไม่ใช้ถูกยกเลิก
-- - ฐานข้อมูลเก็บเฉพาะ HMAC-SHA256 ของรหัสพร้อม pepper ไม่เก็บรหัสจริง
-- - ผู้ส่งที่ไม่ผูกถูกเพิกเฉยทั้งสองทาง: ไม่บันทึกข้อความ ไม่สร้างออเดอร์ ไม่ตอบ
-- - การตอบกลับใช้ reply token เท่านั้น ไม่มี push/multicast/broadcast
-- - จำกัดการลองผูกที่ 5 ครั้งต่อ 10 นาทีต่อบัญชี LINE

alter table public.users
  add column line_user_id text,
  add column line_linked_at timestamptz;

-- unique ปล่อย NULL ได้หลายแถว จึงใช้แทน "หนึ่ง LINE ต่อหนึ่งบัญชี" ได้ตรง ๆ
create unique index users_line_user_id_key
  on public.users (line_user_id);

alter table public.users
  add constraint users_line_link_pair_check
    check ((line_user_id is null) = (line_linked_at is null)),
  add constraint users_line_user_id_not_blank
    check (line_user_id is null or length(btrim(line_user_id)) > 0);

create table public.line_link_codes (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.users (id) on delete cascade,
  code_hash text not null check (length(btrim(code_hash)) > 0),
  created_at timestamptz not null default now(),
  expires_at timestamptz not null,
  used_at timestamptz,
  revoked_at timestamptz,
  check (expires_at > created_at)
);

-- hash ที่ยังใช้งานอยู่ต้องไม่ซ้ำ แต่ hash ของรหัสที่ใช้แล้ว/ถูกยกเลิกซ้ำกันได้
create unique index line_link_codes_active_hash_key
  on public.line_link_codes (code_hash)
  where used_at is null and revoked_at is null;

create index line_link_codes_user_key
  on public.line_link_codes (user_id, created_at desc);

-- เก็บเฉพาะผลที่ถูกบันทึกจริง: rate_limited ไม่ถูกบันทึกเพราะการบันทึก
-- ทุกครั้งที่ถูกปฏิเสธจะทำให้หน้าต่าง 10 นาทีเลื่อนไปเรื่อย ๆ
create table public.line_link_attempts (
  id bigint generated always as identity primary key,
  line_user_id text not null check (length(btrim(line_user_id)) > 0),
  outcome text not null check (
    outcome in (
      'ok',
      'code_not_found',
      'code_expired',
      'code_used',
      'already_linked',
      'user_already_linked',
      'user_inactive'
    )
  ),
  attempted_at timestamptz not null default now()
);

create index line_link_attempts_rate_key
  on public.line_link_attempts (line_user_id, attempted_at desc);

alter table public.line_link_codes enable row level security;
alter table public.line_link_attempts enable row level security;

revoke all on table public.line_link_codes from anon, authenticated;
revoke all on table public.line_link_attempts from anon, authenticated;

-- ออกหรือต่ออายุรหัสให้บัญชีที่ยัง active และยังไม่ผูก LINE
--
-- การออกใหม่ในบัญชีเดียวกันยกเลิกรหัสเดิมที่ยังไม่ถูกใช้
-- และกวาดรหัสที่หมดอายุแล้วให้พ้นจาก unique index ของ hash ที่ยังใช้งาน
create function public.issue_line_link_code(
  p_user_id uuid,
  p_code_hash text
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_user public.users%rowtype;
  v_expires timestamptz := now() + interval '10 minutes';
begin
  if p_code_hash is null or length(btrim(p_code_hash)) = 0 then
    raise exception 'code hash ว่าง';
  end if;

  select * into v_user
  from public.users
  where id = p_user_id
  for update;

  if v_user.id is null then
    return jsonb_build_object('outcome', 'user_not_found');
  end if;

  if v_user.status <> 'active' then
    return jsonb_build_object('outcome', 'user_inactive');
  end if;

  if v_user.line_user_id is not null then
    return jsonb_build_object('outcome', 'already_linked');
  end if;

  update public.line_link_codes
     set revoked_at = now()
   where user_id = p_user_id
     and used_at is null
     and revoked_at is null;

  update public.line_link_codes
     set revoked_at = now()
   where used_at is null
     and revoked_at is null
     and expires_at <= now();

  insert into public.line_link_codes (user_id, code_hash, expires_at)
  values (p_user_id, p_code_hash, v_expires);

  return jsonb_build_object('outcome', 'ok', 'expires_at', v_expires);
end;
$$;

revoke all on function public.issue_line_link_code(uuid, text) from public;
grant execute on function public.issue_line_link_code(uuid, text)
  to service_role;

-- แลกรหัสเป็นบัญชี Staff
--
-- ลำดับการตรวจ: event ซ้ำ -> จำกัดจำนวนครั้ง -> LINE ผูกแล้วหรือยัง
-- -> รหัสถูกต้อง/หมดอายุ -> บัญชีปลายทางยังว่างไหม -> ผูก
--
-- p_now รับเข้ามาเพื่อให้เทสต์จำลองเวลาได้ โดย production ใช้ now() ของฐานข้อมูล
-- p_webhook_event_id ใช้กัน event เดิมที่ LINE ส่งซ้ำหลัง response หาย
create function public.redeem_line_link_code(
  p_line_user_id text,
  p_code_hash text,
  p_now timestamptz default now(),
  p_webhook_event_id text default null
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_attempts integer;
  v_claimed integer;
  v_code public.line_link_codes%rowtype;
  v_user public.users%rowtype;
  v_linked public.users%rowtype;
  v_any_code public.line_link_codes%rowtype;
begin
  if p_line_user_id is null
     or length(btrim(p_line_user_id)) = 0
     or p_code_hash is null
     or length(btrim(p_code_hash)) = 0 then
    return jsonb_build_object('outcome', 'code_not_found');
  end if;

  -- กันผลข้างเคียงซ้ำเมื่อ LINE ส่ง event เดิมมาอีก (FR-003)
  -- insert อยู่ใน transaction เดียวกับการผูก จึง rollback พร้อมกันถ้าพลาด
  if p_webhook_event_id is not null then
    insert into public.webhook_events (webhook_event_id, event_type)
    values (p_webhook_event_id, 'message')
    on conflict (webhook_event_id) do nothing;

    get diagnostics v_claimed = row_count;

    if v_claimed = 0 then
      return jsonb_build_object('outcome', 'duplicate');
    end if;
  end if;

  select count(*) into v_attempts
  from public.line_link_attempts
  where line_user_id = p_line_user_id
    and attempted_at > p_now - interval '10 minutes';

  if v_attempts >= 5 then
    return jsonb_build_object('outcome', 'rate_limited');
  end if;

  select * into v_linked
  from public.users
  where line_user_id = p_line_user_id;

  if v_linked.id is not null then
    insert into public.line_link_attempts (
      line_user_id, outcome, attempted_at
    )
    values (p_line_user_id, 'already_linked', p_now);

    return jsonb_build_object(
      'outcome', 'already_linked',
      'display_name', v_linked.display_name
    );
  end if;

  -- ล็อกเจ้าของก่อนรหัส (users -> line_link_codes) ให้ลำดับเดียวกับ
  -- issue_line_link_code เพื่อไม่ให้สองฟังก์ชันที่ทำงานพร้อมกัน deadlock
  select u.* into v_user
  from public.users u
  join public.line_link_codes c on c.user_id = u.id
  where c.code_hash = p_code_hash
    and c.used_at is null
    and c.revoked_at is null
  for update of u;

  if v_user.id is null then
    -- แยกรหัสที่เคยใช้แล้วออกจากรหัสที่ไม่รู้จัก เพื่อให้ข้อความตรงจริง
    select * into v_any_code
    from public.line_link_codes c
    where c.code_hash = p_code_hash
    order by c.created_at desc
    limit 1;

    if v_any_code.id is not null and v_any_code.used_at is not null then
      insert into public.line_link_attempts (
        line_user_id, outcome, attempted_at
      )
      values (p_line_user_id, 'code_used', p_now);

      return jsonb_build_object('outcome', 'code_used');
    end if;

    insert into public.line_link_attempts (
      line_user_id, outcome, attempted_at
    )
    values (p_line_user_id, 'code_not_found', p_now);

    return jsonb_build_object('outcome', 'code_not_found');
  end if;

  -- ล็อกรหัสอีกครั้งหลังได้ล็อกเจ้าของแล้ว; อาจถูกยกเลิกไประหว่างรอ
  select * into v_code
  from public.line_link_codes c
  where c.code_hash = p_code_hash
    and c.user_id = v_user.id
    and c.used_at is null
    and c.revoked_at is null
  for update;

  if v_code.id is null then
    insert into public.line_link_attempts (
      line_user_id, outcome, attempted_at
    )
    values (p_line_user_id, 'code_not_found', p_now);

    return jsonb_build_object('outcome', 'code_not_found');
  end if;

  if v_code.expires_at <= p_now then
    update public.line_link_codes
       set revoked_at = p_now
     where id = v_code.id;

    insert into public.line_link_attempts (
      line_user_id, outcome, attempted_at
    )
    values (p_line_user_id, 'code_expired', p_now);

    return jsonb_build_object('outcome', 'code_expired');
  end if;

  if v_user.status <> 'active' then
    insert into public.line_link_attempts (
      line_user_id, outcome, attempted_at
    )
    values (p_line_user_id, 'user_inactive', p_now);

    return jsonb_build_object('outcome', 'user_inactive');
  end if;

  if v_user.line_user_id is not null then
    insert into public.line_link_attempts (
      line_user_id, outcome, attempted_at
    )
    values (p_line_user_id, 'user_already_linked', p_now);

    return jsonb_build_object(
      'outcome', 'user_already_linked',
      'display_name', v_user.display_name
    );
  end if;

  -- unique index กันสองคำขอที่ผูก LINE เดียวกันพร้อมกัน
  begin
    update public.users
       set line_user_id = p_line_user_id,
           line_linked_at = p_now,
           updated_at = p_now
     where id = v_user.id;
  exception when unique_violation then
    insert into public.line_link_attempts (
      line_user_id, outcome, attempted_at
    )
    values (p_line_user_id, 'user_already_linked', p_now);

    return jsonb_build_object(
      'outcome', 'user_already_linked',
      'display_name', v_user.display_name
    );
  end;

  update public.line_link_codes
     set used_at = p_now
   where id = v_code.id;

  insert into public.line_link_attempts (
    line_user_id, outcome, attempted_at
  )
  values (p_line_user_id, 'ok', p_now);

  return jsonb_build_object(
    'outcome', 'ok',
    'display_name', v_user.display_name
  );
end;
$$;

revoke all on function public.redeem_line_link_code(
  text, text, timestamptz, text
) from public;
grant execute on function public.redeem_line_link_code(
  text, text, timestamptz, text
) to service_role;

-- Super Admin ยกเลิกการเชื่อมและรหัสที่ยังไม่ถูกใช้ของผู้ใช้
create function public.unlink_line_account(p_user_id uuid)
returns boolean
language plpgsql
security definer
set search_path = public
as $$
begin
  if not exists (select 1 from public.users where id = p_user_id) then
    return false;
  end if;

  update public.users
     set line_user_id = null,
         line_linked_at = null,
         updated_at = now()
   where id = p_user_id;

  update public.line_link_codes
     set revoked_at = now()
   where user_id = p_user_id
     and used_at is null
     and revoked_at is null;

  return true;
end;
$$;

revoke all on function public.unlink_line_account(uuid) from public;
grant execute on function public.unlink_line_account(uuid) to service_role;
