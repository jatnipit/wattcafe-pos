-- Ticket 02: บัญชีคนของร้านและบทบาท Staff/Super Admin
--
-- หลักการ (ADR-0004):
-- - Supabase Auth เป็นผู้ยืนยันตัวตน (Google) และปิด signup
-- - บัญชีถูกสร้างล่วงหน้าโดยอีเมล แล้วผูกกับ auth user ตอนล็อกอินครั้งแรก
-- - บทบาทและสถานะอยู่ในตารางนี้ และถูกอ่านจากฐานข้อมูลทุกครั้ง (ไม่เชื่อ claim)
-- - ไม่มี FK ไป auth.users เพราะ auth ไม่ถูก dump ตอน backup (docs/setup-ops-repo.md)

create type public.user_role as enum ('staff', 'super_admin');
create type public.user_status as enum ('active', 'suspended');

create table public.users (
  id uuid primary key default gen_random_uuid(),
  -- ว่างได้จนกว่าจะล็อกอินครั้งแรก แล้วผูกด้วยอีเมลใน claim_app_user()
  supabase_user_id uuid unique,
  -- เก็บเป็นตัวพิมพ์เล็กเสมอ เพื่อเทียบอีเมลแบบไม่สนตัวพิมพ์
  email text not null check (email = lower(email)),
  display_name text not null check (length(btrim(display_name)) > 0),
  role public.user_role not null default 'staff',
  status public.user_status not null default 'active',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

-- unique แบบ expression เพื่อกันอีเมลซ้ำโดยไม่สนตัวพิมพ์
create unique index users_email_lower_key on public.users (lower(email));

alter table public.users enable row level security;

-- ไม่มี policy โดยตั้งใจ: ตารางนี้เปิดให้ service_role และ security definer
-- ด้านล่างเท่านั้น เบราว์เซอร์ไม่ต้องอ่านตารางผู้ใช้ตรง ๆ
revoke all on table public.users from anon, authenticated;

-- ใช้ใน RLS ของตารางอื่น (เริ่มที่ messages) โดยไม่ต้องให้สิทธิ์ SELECT บน users
create function public.current_app_user_active()
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1
    from public.users
    where supabase_user_id = auth.uid()
      and status = 'active'
  );
$$;

revoke all on function public.current_app_user_active() from public, anon;
grant execute on function public.current_app_user_active() to authenticated;

-- ผูก auth user กับบัญชีที่สร้างล่วงหน้าด้วยอีเมล แล้วคืนแถวของบัญชีนั้น
--
-- เรียกด้วย JWT ของผู้ใช้เอง (ไม่ใช้ service role) ดังนั้น auth.uid() คือ
-- subject ที่ Supabase Auth ยืนยันแล้ว และ auth.jwt()->>'email' คืออีเมล
-- ที่ยืนยันแล้วเช่นกัน (Google OAuth)
--
-- คืน SETOF เพื่อให้ "ไม่มีบัญชี" = ศูนย์แถว ฟังก์ชันที่คืน composite เดี่ยว
-- จะได้หนึ่งแถวที่ทุกคอลัมน์เป็น null ซึ่งผู้เรียกต้องมาตรวจซ้ำอีกชั้น
create function public.claim_app_user()
returns setof public.users
language plpgsql
security definer
set search_path = public
as $$
declare
  v_uid uuid := auth.uid();
  v_email text := nullif(auth.jwt() ->> 'email', '');
  v_user public.users;
begin
  if v_uid is null then
    return;
  end if;

  select * into v_user
  from public.users
  where supabase_user_id = v_uid;

  if v_user.id is not null then
    return next v_user;
    return;
  end if;

  if v_email is null then
    return;
  end if;

  -- ผูกได้เฉพาะแถวที่ยังไม่เคยผูก ถ้าอีเมลนี้ถูกบัญชีอื่นจองแล้วจะไม่ถูกเขียนทับ
  update public.users
     set supabase_user_id = v_uid,
         updated_at = now()
   where lower(email) = lower(v_email)
     and supabase_user_id is null
  returning * into v_user;

  if v_user.id is not null then
    return next v_user;
    return;
  end if;

  -- แพ้การแข่งกันผูกพร้อมกัน: อ่านแถวที่อีกคำขอเพิ่งผูกไป
  select * into v_user
  from public.users
  where supabase_user_id = v_uid;

  if v_user.id is not null then
    return next v_user;
  end if;

  return;
end;
$$;

revoke all on function public.claim_app_user() from public, anon;
grant execute on function public.claim_app_user() to authenticated;

-- Ticket 01 เปิด RLS ไว้แต่ยังไม่มี policy ให้ Staff อ่านกระดาน
-- เพิ่ม policy อ่านอย่างเดียวสำหรับบัญชีที่ยัง active (เขียนยังผ่าน service_role)
create policy "active app users read messages"
  on public.messages
  for select
  to authenticated
  using (public.current_app_user_active());
