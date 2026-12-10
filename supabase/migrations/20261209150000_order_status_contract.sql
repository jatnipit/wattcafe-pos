-- Ticket 05: contract — เหลือสถานะ Received, Delivering, Delivered, Cancelled
--
-- หลักการ:
-- - ใบเก่าที่เป็น draft/preparing ถูกย้ายเป็น received โดยไม่ลบใบหรือรายการ
-- - enum ใหม่มีสี่ค่า และค่าเริ่มต้นของ orders.status เปลี่ยนเป็น received
-- - RPC ที่ผูกกับคำว่า draft ถูกถอดออก และ RPC ที่ยังใช้อยู่เหลือเงื่อนไข received
-- - รอบล้างรายวันไม่รู้จักหมวด draftOrders อีกต่อไป
--
-- ประวัติใน migration และ ADR รุ่นก่อนยังเก็บคำ draft/preparing ไว้ตามเดิม
-- เพราะเป็นบันทึกว่า ณ ตอนนั้นระบบตัดสินใจอะไร

-- ฟังก์ชันที่ผูกกับ enum เดิมต้องถูกถอดก่อนสลับชนิด
drop function if exists public.confirm_draft_order(uuid, integer, uuid);
drop function if exists public.confirm_draft_order(uuid, integer);
drop function if exists public.transition_order_status(
  uuid, integer, public.order_status, uuid, text, text
);

-- เก็บชนิดเดิมไว้ชั่วคราวเพื่อ cast คอลัมน์แล้วค่อยทิ้ง
alter type public.order_status rename to order_status_old;

create type public.order_status as enum (
  'received',
  'delivering',
  'delivered',
  'cancelled'
);

alter table public.orders
  alter column status drop default;

-- ใบที่ยังค้างจาก flow เก่ากลายเป็น received โดยไม่สูญเสียแถวหรือรายการ
alter table public.orders
  alter column status type public.order_status
  using (
    case
      when status::text in ('draft', 'preparing') then 'received'
      else status::text
    end
  )::public.order_status;

alter table public.orders
  alter column status set default 'received';

-- ประวัติที่อ้างสถานะเก่าถูกแปลงเป็น received เช่นกัน
alter table public.order_status_history
  alter column from_status type public.order_status
    using (
      case
        when from_status::text in ('draft', 'preparing') then 'received'
        else from_status::text
      end
    )::public.order_status,
  alter column to_status type public.order_status
    using (
      case
        when to_status::text in ('draft', 'preparing') then 'received'
        else to_status::text
      end
    )::public.order_status;

drop type public.order_status_old;

-- ฟังก์ชันเปลี่ยนสถานะ: เส้นทาง Received → Delivering → Delivered และยกเลิกตามสิทธิ์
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
    -- ยกเลิกได้เฉพาะก่อนส่งถึงมือลูกค้า; delivered/cancelled เป็นปลายทาง
    if v_from_status not in ('received', 'delivering') then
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
    (v_from_status = 'received' and p_to_status = 'delivering')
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

-- แก้ไขได้เฉพาะใบ received ที่ยังไม่ถูกย้ายเข้า Trash
create or replace function public.update_editable_order(
  p_order_id uuid,
  p_expected_version integer,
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
  select * into v_order
  from public.orders
  where id = p_order_id
  for update;

  if v_order.id is null then
    return jsonb_build_object('outcome', 'not_found');
  end if;

  if v_order.deleted_at is not null or v_order.status <> 'received' then
    return jsonb_build_object('outcome', 'not_editable');
  end if;

  if v_order.version <> p_expected_version then
    return jsonb_build_object('outcome', 'version_conflict');
  end if;

  update public.orders
     set customer_name = nullif(btrim(coalesce(p_customer_name, '')), ''),
         note = nullif(btrim(coalesce(p_note, '')), ''),
         version = version + 1,
         updated_at = now()
   where id = v_order.id
   returning * into v_order;

  delete from public.order_items where order_id = v_order.id;
  perform public.insert_order_items(v_order.id, p_items);

  return jsonb_build_object('outcome', 'ok', 'order', to_jsonb(v_order));
end;
$$;

-- ย้ายใบ received ที่ยังไม่ถูกย้ายเข้าถังขยะ
create or replace function public.move_order_to_trash(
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
begin
  select * into v_order
  from public.orders
  where id = p_order_id
  for update;

  if v_order.id is null or v_order.deleted_at is not null then
    return jsonb_build_object('outcome', 'not_found');
  end if;

  if v_order.status <> 'received' then
    return jsonb_build_object('outcome', 'not_deletable');
  end if;

  if v_order.version <> p_expected_version then
    return jsonb_build_object('outcome', 'version_conflict');
  end if;

  update public.orders
     set deleted_at = now(),
         version = version + 1,
         updated_at = now()
   where id = v_order.id
   returning * into v_order;

  return jsonb_build_object('outcome', 'ok', 'order', to_jsonb(v_order));
end;
$$;

revoke all on function public.move_order_to_trash(uuid, integer) from public;
grant execute on function public.move_order_to_trash(uuid, integer)
  to service_role;

-- กู้คืนได้เฉพาะใบ received ที่อยู่ในถังขยะ
create or replace function public.restore_trashed_order(p_order_id uuid)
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

  if v_order.deleted_at is null then
    return jsonb_build_object('outcome', 'not_deleted');
  end if;

  if v_order.status <> 'received' then
    return jsonb_build_object('outcome', 'not_restorable');
  end if;

  update public.orders
     set deleted_at = null,
         version = version + 1,
         updated_at = now()
   where id = v_order.id
   returning * into v_order;

  return jsonb_build_object('outcome', 'ok', 'order', to_jsonb(v_order));
end;
$$;

revoke all on function public.restore_trashed_order(uuid) from public;
grant execute on function public.restore_trashed_order(uuid)
  to service_role;

-- intake ยังต้องปิดหน้าต่างให้ใบที่เพิ่งสร้างหรือกำลังดำเนินอยู่
create or replace function public.finalize_received_intake(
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

  if v_order.status not in ('received', 'delivering', 'delivered') then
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

-- ทุกใบที่ไม่ถูกย้ายเข้า Trash บันทึกการชำระได้ เพราะเริ่มที่ received แล้ว
create or replace function public.record_order_payment(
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

  if v_order.version <> p_expected_version then
    return jsonb_build_object('outcome', 'version_conflict');
  end if;

  select * into v_payment
  from public.payment
  where order_id = v_order.id
  for update;

  v_from_status := coalesce(v_payment.status, 'unpaid');

  v_paid_at := case
    when v_status = 'paid' then coalesce(v_payment.paid_at, now())
    else null
  end;

  v_amount := case when v_status = 'paid' then p_amount_received else null end;
  v_reference := case
    when v_status = 'paid' then nullif(btrim(coalesce(p_transfer_reference, '')), '')
    else null
  end;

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

-- รอบล้างรายวัน: ไม่มีหมวด draftOrders เพราะไม่มีสถานะ draft แล้ว
create or replace function public.run_daily_purge(
  p_now timestamptz default now(),
  p_dry_run boolean default false
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_purge_date date := (p_now at time zone 'Asia/Bangkok')::date;
  v_short_cutoff timestamptz := p_now - interval '45 days';
  v_long_cutoff timestamptz := p_now - interval '1 year';
  v_messages bigint;
  v_trash_orders bigint;
  v_completed_orders bigint;
  v_deleted_messages bigint := 0;
  v_deleted_trash bigint := 0;
  v_deleted_completed bigint := 0;
  v_inserted date;
  v_deleted jsonb;
begin
  perform pg_advisory_xact_lock(
    hashtextextended('wattcafe-daily-purge', 0)
  );

  if not p_dry_run then
    insert into public.purge_runs (purge_date)
    values (v_purge_date)
    on conflict (purge_date) do nothing
    returning purge_date into v_inserted;

    if v_inserted is null then
      return jsonb_build_object(
        'skipped', true,
        'dryRun', false,
        'purgeDate', v_purge_date,
        'counts', jsonb_build_object(
          'messages', 0,
          'trashOrders', 0,
          'completedOrders', 0
        ),
        'deleted', jsonb_build_object(
          'messages', 0,
          'trashOrders', 0,
          'completedOrders', 0
        )
      );
    end if;
  end if;

  select count(*) into v_messages
  from public.messages m
  where m.received_at < v_short_cutoff;

  select count(*) into v_trash_orders
  from public.orders o
  where o.deleted_at is not null
    and o.deleted_at <= v_short_cutoff;

  select count(*) into v_completed_orders
  from public.orders o
  left join public.payment p on p.order_id = o.id
  where o.status in ('delivered', 'cancelled')
    and o.deleted_at is null
    and greatest(
      o.created_at,
      coalesce(o.delivered_at, o.created_at),
      coalesce(o.cancelled_at, o.created_at),
      coalesce(p.paid_at, o.created_at)
    ) < v_long_cutoff;

  if p_dry_run then
    return jsonb_build_object(
      'skipped', false,
      'dryRun', true,
      'purgeDate', v_purge_date,
      'counts', jsonb_build_object(
        'messages', v_messages,
        'trashOrders', v_trash_orders,
        'completedOrders', v_completed_orders
      ),
      'deleted', jsonb_build_object(
        'messages', 0,
        'trashOrders', 0,
        'completedOrders', 0
      )
    );
  end if;

  delete from public.orders o
  where o.deleted_at is not null
    and o.deleted_at <= v_short_cutoff;
  get diagnostics v_deleted_trash = row_count;

  delete from public.orders o
  where o.id in (
    select o2.id
    from public.orders o2
    left join public.payment p on p.order_id = o2.id
    where o2.status in ('delivered', 'cancelled')
      and o2.deleted_at is null
      and greatest(
        o2.created_at,
        coalesce(o2.delivered_at, o2.created_at),
        coalesce(o2.cancelled_at, o2.created_at),
        coalesce(p.paid_at, o2.created_at)
      ) < v_long_cutoff
  );
  get diagnostics v_deleted_completed = row_count;

  delete from public.messages m
  where m.received_at < v_short_cutoff;
  get diagnostics v_deleted_messages = row_count;

  v_deleted := jsonb_build_object(
    'messages', v_deleted_messages,
    'trashOrders', v_deleted_trash,
    'completedOrders', v_deleted_completed
  );

  update public.purge_runs
  set deleted = v_deleted
  where purge_date = v_purge_date;

  return jsonb_build_object(
    'skipped', false,
    'dryRun', false,
    'purgeDate', v_purge_date,
    'counts', v_deleted,
    'deleted', v_deleted
  );
end;
$$;

revoke all on function public.run_daily_purge(timestamptz, boolean)
  from public;
grant execute on function public.run_daily_purge(timestamptz, boolean)
  to service_role;
