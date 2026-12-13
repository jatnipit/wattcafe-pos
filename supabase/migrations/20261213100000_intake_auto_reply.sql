-- Ticket 09: ตอบลิสต์ออเดอร์อัตโนมัติครั้งเดียวหลังหน้าต่าง intake ปิด
--
-- ระบบตอบด้วย reply token ของข้อความล่าสุดในหน้าต่าง (ไม่เก็บ token ลงฐานข้อมูล)
-- แต่ละใบอาจมีหลาย job ที่รอปิดหน้าต่างพร้อมกันจาก burst หลายคำขอ
-- จึงต้องมีการจองสิทธิ์ตอบแบบ atomic: ใบหนึ่งตอบได้ครั้งเดียว
--
-- intake_replied_at ไม่ถูกล้างแม้ข้อความมาช้าแล้ว reopen หน้าต่าง
-- (เจตนา: ไม่ตอบซ้ำ) และออเดอร์ที่สร้างเองไม่มีค่า này

alter table public.orders
  add column intake_replied_at timestamptz;

create function public.claim_intake_reply(p_order_id uuid)
returns boolean
language plpgsql
security definer
set search_path = public
as $$
declare
  v_updated integer;
begin
  update public.orders
     set intake_replied_at = now()
   where id = p_order_id
     and intake_finalized_at is not null
     and intake_replied_at is null
     and deleted_at is null;

  get diagnostics v_updated = row_count;

  return v_updated > 0;
end;
$$;

revoke all on function public.claim_intake_reply(uuid) from public;
grant execute on function public.claim_intake_reply(uuid) to service_role;
