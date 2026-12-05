-- Ticket 09: บันทึกการชำระเงินและเวลาที่ชำระ
--
-- หลักการ (ADR-0001):
-- - ยอดขายนับจากวันที่ชำระเงิน ไม่ใช่วันที่สั่งหรือวันที่ส่ง
-- - ร้านเป็นผู้เปลี่ยนสถานะการชำระเอง ระบบไม่ตรวจสลิป ไม่คำนวณเงินทอน
--   ไม่รองรับจ่ายบางส่วน และไม่มีแนวคิดการคืนเงิน
-- - ทุกการเปลี่ยนสถานะการชำระเก็บผู้ทำ เวลา และสถานะก่อน–หลัง
-- - วิธีจ่ายเป็นเงินสดหรือโอน; จำนวนเงินที่รับและเลขอ้างอิงการโอนไม่บังคับ
--
-- ตาราง payment เก็บสถานะปัจจุบันหนึ่งแถวต่อออเดอร์
-- ตาราง payment_history เก็บทุกครั้งที่บันทึก เพื่อตรวจย้อนหลัง

create type public.payment_method as enum ('cash', 'transfer');
create type public.payment_status as enum ('unpaid', 'paid');

create table public.payment (
  order_id uuid primary key references public.orders (id) on delete cascade,
  status public.payment_status not null default 'unpaid',
  method public.payment_method,
  paid_at timestamptz,
  amount_received integer
    check (amount_received is null or amount_received between 0 and 1000000000),
  transfer_reference text
    check (
      transfer_reference is null
      or length(btrim(transfer_reference)) between 1 and 120
    ),
  updated_by uuid references public.users (id) on delete set null,
  updated_at timestamptz not null default now(),
  -- ชำระแล้วต้องมีวิธีจ่ายและเวลาชำระ; ยังไม่ชำระต้องไม่มีทั้งสองอย่าง
  check (
    (status = 'unpaid' and method is null and paid_at is null)
    or (status = 'paid' and method is not null and paid_at is not null)
  )
);

create table public.payment_history (
  id uuid primary key default gen_random_uuid(),
  order_id uuid not null references public.orders (id) on delete cascade,
  from_status public.payment_status not null,
  to_status public.payment_status not null,
  method public.payment_method,
  paid_at timestamptz,
  amount_received integer,
  transfer_reference text,
  -- null ได้เมื่อผู้ทำถูกลบภายหลัง แต่ปกติมีเสมอเมื่อเรียกผ่าน API
  changed_by uuid references public.users (id) on delete set null,
  changed_at timestamptz not null default now()
);

create index payment_history_order_idx
  on public.payment_history (order_id, changed_at);

alter table public.payment enable row level security;
alter table public.payment_history enable row level security;

create policy "active app users read payment"
  on public.payment for select to authenticated
  using (public.current_app_user_active());

create policy "active app users read payment history"
  on public.payment_history for select to authenticated
  using (public.current_app_user_active());

-- บันทึกการชำระเงิน: ตรวจ version แล้วเขียนสถานะปัจจุบันและประวัติในทรานแซกชันเดียว
--
-- p_payment_status: 'unpaid' หรือ 'paid'
-- p_payment_method: 'cash' หรือ 'transfer' (ต้องมีเมื่อ paid)
-- p_amount_received: จำนวนเงินที่รับเป็นสตางค์ (null ได้)
-- p_transfer_reference: เลขอ้างอิงการโอน (null ได้)
--
-- การเปลี่ยน paid -> paid ที่แก้เฉพาะรายละเอียดจะคง paid_at เดิม
-- การเปลี่ยน paid -> unpaid จะล้างวิธีจ่าย เวลาชำระ และรายละเอียดทั้งหมด
-- แต่ประวัติก่อนหน้ายังอยู่
create function public.record_order_payment(
  p_order_id uuid,
  p_expected_version integer,
  p_payment_status text,
  p_payment_method text,
  p_amount_received integer,
  p_transfer_reference text,
  p_actor_id uuid
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_order public.orders%rowtype;
  v_payment public.payment%rowtype;
  v_from_status public.payment_status;
  v_status public.payment_status;
  v_method public.payment_method;
  v_paid_at timestamptz;
  v_amount integer;
  v_reference text;
begin
  if p_payment_status is null
     or p_payment_status not in ('unpaid', 'paid') then
    return jsonb_build_object('outcome', 'invalid_payment_status');
  end if;

  v_status := p_payment_status::public.payment_status;

  if v_status = 'paid' then
    if p_payment_method is null
       or p_payment_method not in ('cash', 'transfer') then
      return jsonb_build_object('outcome', 'method_required');
    end if;

    v_method := p_payment_method::public.payment_method;
  end if;

  select * into v_order
  from public.orders
  where id = p_order_id
  for update;

  if v_order.id is null or v_order.deleted_at is not null then
    return jsonb_build_object('outcome', 'not_found');
  end if;

  if v_order.status = 'draft' then
    return jsonb_build_object('outcome', 'not_payable');
  end if;

  if v_order.version <> p_expected_version then
    return jsonb_build_object('outcome', 'version_conflict');
  end if;

  select * into v_payment
  from public.payment
  where order_id = v_order.id
  for update;

  v_from_status := coalesce(v_payment.status, 'unpaid');

  -- paid_at ถูกตั้งโดยเซิร์ฟเวอร์เมื่อเปลี่ยนเป็นชำระแล้วครั้งแรก
  -- และคงเดิมเมื่อแก้รายละเอียดของการชำระที่ยัง paid อยู่
  v_paid_at := case
    when v_status = 'paid' then coalesce(v_payment.paid_at, now())
    else null
  end;

  v_amount := case when v_status = 'paid' then p_amount_received else null end;
  v_reference := case
    when v_status = 'paid' then nullif(btrim(coalesce(p_transfer_reference, '')), '')
    else null
  end;

  -- ยังไม่มีแถวและยังไม่ชำระ = ไม่มีอะไรต้องบันทึก
  if v_payment.order_id is null and v_status = 'unpaid' then
    return jsonb_build_object(
      'outcome', 'ok',
      'order', to_jsonb(v_order),
      'payment', null
    );
  end if;

  if v_payment.order_id is not null
     and v_payment.status = v_status
     and v_payment.method is not distinct from v_method
     and v_payment.paid_at is not distinct from v_paid_at
     and v_payment.amount_received is not distinct from v_amount
     and v_payment.transfer_reference is not distinct from v_reference then
    return jsonb_build_object(
      'outcome', 'ok',
      'order', to_jsonb(v_order),
      'payment', to_jsonb(v_payment)
    );
  end if;

  insert into public.payment (
    order_id,
    status,
    method,
    paid_at,
    amount_received,
    transfer_reference,
    updated_by
  )
  values (
    v_order.id,
    v_status,
    v_method,
    v_paid_at,
    v_amount,
    v_reference,
    p_actor_id
  )
  on conflict (order_id) do update
    set status = excluded.status,
        method = excluded.method,
        paid_at = excluded.paid_at,
        amount_received = excluded.amount_received,
        transfer_reference = excluded.transfer_reference,
        updated_by = excluded.updated_by,
        updated_at = now()
  returning * into v_payment;

  update public.orders
     set version = version + 1,
         updated_at = now()
   where id = v_order.id
   returning * into v_order;

  insert into public.payment_history (
    order_id,
    from_status,
    to_status,
    method,
    paid_at,
    amount_received,
    transfer_reference,
    changed_by
  )
  values (
    v_order.id,
    v_from_status,
    v_status,
    v_method,
    v_paid_at,
    v_amount,
    v_reference,
    p_actor_id
  );

  return jsonb_build_object(
    'outcome', 'ok',
    'order', to_jsonb(v_order),
    'payment', to_jsonb(v_payment)
  );
end;
$$;

revoke all on function public.record_order_payment(
  uuid, integer, text, text, integer, text, uuid
) from public;
grant execute on function public.record_order_payment(
  uuid, integer, text, text, integer, text, uuid
) to service_role;
