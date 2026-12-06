-- Ticket 12: ล้างข้อมูลรายวันจาก webhook (ADR-0007)
--
-- หลักการ:
-- - ไม่มี pg_cron และไม่มี cron ภายนอก งานล้างทำงานใน webhook แรกของแต่ละวัน
--   ตามเวลา Asia/Bangkok เพราะการที่มีข้อมูลใหม่หมายความว่ามี webhook เข้ามาเสมอ
-- - `purge_runs.purge_date` เป็น primary key; insert วันนี้ชนกัน = วันนี้ล้างแล้ว
--   webhook ถัดไปของวันเดียวกันจึงข้ามทั้งรอบ
-- - ลบ (1) ออเดอร์ในถังขยะที่ `deleted_at` ก่อนเริ่มวันนี้
--      (2) ข้อความดิบและออเดอร์ Draft ที่ครบ 45 วัน
--      (3) ออเดอร์ Delivered/Cancelled ที่ครบ 1 ปี
-- - ข้อความดิบลบได้โดยไม่พาออเดอร์และรายการหาย เพราะ `messages.order_id`
--   และ `order_items.message_id` เป็น `on delete set null`
-- - ออเดอร์ที่ชำระในปีปัจจุบันต้องไม่ถูกลบ แม้จะสร้างหรือส่งมานานกว่า 1 ปี
--   จึงคิดอายุจากเวลาล่าสุดของทุกเหตุการณ์ (สร้าง, ส่ง, ยกเลิก, ชำระ)
--
-- dry-run ใช้ฟังก์ชันเดียวกันโดยไม่ insert `purge_runs` และไม่ลบแถวใด
-- สคริปต์ `npm run purge:dry-run` เรียกโหมดนี้เพื่อดูจำนวนก่อนลบจริง

create table public.purge_runs (
  purge_date date primary key,
  ran_at timestamptz not null default now(),
  -- จำนวนแถวที่ลบจริงแยกตามหมวด เก็บไว้ตรวจย้อนหลัง
  deleted jsonb not null default '{}'::jsonb
);

alter table public.purge_runs enable row level security;

-- ไม่มี policy โดยตั้งใจ: งานล้างใช้ service_role เท่านั้น (เหมือนตารางภายในอื่น ๆ)

create function public.run_daily_purge(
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
  v_day_start timestamptz;
  v_short_cutoff timestamptz := p_now - interval '45 days';
  v_long_cutoff timestamptz := p_now - interval '1 year';
  v_messages bigint;
  v_trash_orders bigint;
  v_draft_orders bigint;
  v_completed_orders bigint;
  v_deleted_messages bigint := 0;
  v_deleted_trash bigint := 0;
  v_deleted_drafts bigint := 0;
  v_deleted_completed bigint := 0;
  v_inserted date;
  v_deleted jsonb;
begin
  v_day_start := (v_purge_date::timestamp at time zone 'Asia/Bangkok');

  -- กันสอง webhook ที่มาพร้อมกันไม่ให้คำนวณและลบซ้ำ
  perform pg_advisory_xact_lock(
    hashtextextended('wattcafe-daily-purge', 0)
  );

  -- ขั้นแรกของรอบจริง: จองวันนี้ ถ้าชนแปลว่าวันนี้ล้างไปแล้ว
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
          'draftOrders', 0,
          'completedOrders', 0
        ),
        'deleted', jsonb_build_object(
          'messages', 0,
          'trashOrders', 0,
          'draftOrders', 0,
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
    and o.deleted_at < v_day_start;

  -- ใบที่อยู่ในถังขยะถูกนับในหมวดถังขยะแล้ว จึงไม่นับซ้ำที่นี่
  select count(*) into v_draft_orders
  from public.orders o
  where o.status = 'draft'
    and o.deleted_at is null
    and o.created_at < v_short_cutoff;

  -- ใช้เวลาล่าสุดของทุกเหตุการณ์เป็นเกณฑ์อายุ เพื่อไม่ให้ยอดขายปีปัจจุบันหาย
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
        'draftOrders', v_draft_orders,
        'completedOrders', v_completed_orders
      ),
      'deleted', jsonb_build_object(
        'messages', 0,
        'trashOrders', 0,
        'draftOrders', 0,
        'completedOrders', 0
      )
    );
  end if;

  delete from public.orders o
  where o.deleted_at is not null
    and o.deleted_at < v_day_start;
  get diagnostics v_deleted_trash = row_count;

  delete from public.orders o
  where o.status = 'draft'
    and o.deleted_at is null
    and o.created_at < v_short_cutoff;
  get diagnostics v_deleted_drafts = row_count;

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

  -- ลบข้อความหลังลบออเดอร์: order_items.message_id ถูก set null ให้แล้ว
  delete from public.messages m
  where m.received_at < v_short_cutoff;
  get diagnostics v_deleted_messages = row_count;

  v_deleted := jsonb_build_object(
    'messages', v_deleted_messages,
    'trashOrders', v_deleted_trash,
    'draftOrders', v_deleted_drafts,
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
