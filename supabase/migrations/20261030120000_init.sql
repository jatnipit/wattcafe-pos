-- Ticket 01 + 01b: รับข้อความ LINE เข้ามาเก็บและขึ้นกระดาน
-- 01b: ผู้ส่งคือบัญชี LINE ของร้าน ไม่ใช่ลูกค้า จึงเก็บ LINE id บนแถวข้อความเอง
--      ไม่สร้างหรืออัปเดตแถวลูกค้า และไม่ดึงโปรไฟล์จาก LINE (ไม่มี call ขาออก)
-- ยังไม่มีเมนู/ออเดอร์ (ticket 04) และยังไม่มี auth (ticket 02)

-- ตารางนี้สงวนไว้สำหรับฟีเจอร์ลูกค้าในอนาคต (ADR-0006)
-- v1 ไม่เขียนแถวลงตารางนี้เลย
create table public.customers (
  id uuid primary key default gen_random_uuid(),
  -- null ได้ เพราะลูกค้าในอนาคตอาจไม่มีบัญชี LINE (ร้านสร้างเอง)
  line_user_id text unique,
  display_name text,
  first_seen_at timestamptz not null default now(),
  last_seen_at timestamptz not null default now()
);

-- primary key ของ webhook_events คือ webhookEventId ของ LINE
-- การ insert ชนกันจึงเป็นกลไกกัน event ซ้ำทั้งระบบ
create table public.webhook_events (
  webhook_event_id text primary key,
  event_type text not null,
  received_at timestamptz not null default now()
);

create table public.messages (
  id uuid primary key default gen_random_uuid(),
  webhook_event_id text not null unique
    references public.webhook_events (webhook_event_id) on delete cascade,
  -- ผู้ส่งคือบัญชี LINE ที่ส่งข้อความเข้า OA ของร้าน (ใน v1 คือบัญชีของร้านเอง)
  sender_line_user_id text not null,
  -- ช่องผูกลูกค้าไว้สำหรับอนาคต ว่างเสมอใน v1
  customer_id uuid
    references public.customers (id) on delete set null,
  body text not null,
  sent_at timestamptz not null,
  received_at timestamptz not null default now()
);

create index messages_received_at_idx on public.messages (received_at desc);

alter table public.customers enable row level security;
alter table public.webhook_events enable row level security;
alter table public.messages enable row level security;

-- ยังไม่มี policy โดยตั้งใจ: ticket 01 เปิดให้เฉพาะ service_role
-- (service_role ข้าม RLS) ส่วน policy สำหรับ Staff มาพร้อม ticket 02

-- รับข้อความหนึ่งครั้งแบบ atomic: กันซ้ำ + insert ข้อความ
-- คืน status = 'duplicate' เมื่อ webhookEventId นี้เคยเข้ามาแล้ว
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
    return query select 'duplicate'::text, null::uuid;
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
