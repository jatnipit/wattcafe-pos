-- ข้อมูลตัวอย่างสำหรับรันบนเครื่อง ให้กระดานไม่ว่างตอนเปิดครั้งแรก
-- ลบทิ้งได้ด้วย: supabase db reset
-- ผู้ส่งคือบัญชี LINE ของร้าน (จำลองด้วย id ตัวอย่าง) ไม่มีแถวใน customers ตาม ADR-0006

insert into public.webhook_events (webhook_event_id, event_type)
values
  ('demo-event-0001', 'message'),
  ('demo-event-0002', 'message'),
  ('demo-event-0003', 'message')
on conflict (webhook_event_id) do nothing;

insert into public.messages (webhook_event_id, sender_line_user_id, body, sent_at)
values
  ('demo-event-0001', 'Udemo00000000000000000000000001', 'โกโก้ปั่น 2 แก้วครับ', now() - interval '18 minutes'),
  ('demo-event-0002', 'Udemo00000000000000000000000001', 'ชาไทยเย็น 1 แก้ว', now() - interval '18 minutes' + interval '5 seconds'),
  ('demo-event-0003', 'Udemo00000000000000000000000001', 'ส่งบ้านเลขที่ 42 หมู่ 5 นะคะ', now() - interval '4 minutes')
on conflict (webhook_event_id) do nothing;

-- ต่อข้อความตัวอย่างเข้า Received Order ผ่านฟังก์ชันเดียวกับ webhook
-- สองข้อความแรกห่างกัน 5 วินาทีจึงอยู่ใบเดียวกัน ข้อความที่สามแยกใบใหม่
select public.attach_message_to_received(
  m.id,
  m.sender_line_user_id,
  m.sent_at,
  case m.webhook_event_id
    when 'demo-event-0001' then (
      select jsonb_build_array(
        jsonb_build_object(
          'menu_id', menu.id,
          'name', menu.name || option_value.name,
          'quantity', 2,
          'unit_price', menu.base_price + option_value.additional_price,
          'options', jsonb_build_array(
            jsonb_build_object(
              'option_value_id', option_value.id,
              'name', option_value.name,
              'additional_price', option_value.additional_price
            )
          )
        )
      )
      from public.menus menu
      join public.option_values option_value on option_value.name = 'ปั่น'
      where menu.name = 'โกโก้'
    )
    when 'demo-event-0002' then (
      select jsonb_build_array(
        jsonb_build_object(
          'menu_id', menu.id,
          'name', menu.name || option_value.name,
          'quantity', 1,
          'unit_price', menu.base_price + option_value.additional_price,
          'options', jsonb_build_array(
            jsonb_build_object(
              'option_value_id', option_value.id,
              'name', option_value.name,
              'additional_price', option_value.additional_price
            )
          )
        )
      )
      from public.menus menu
      join public.option_values option_value on option_value.name = 'เย็น'
      where menu.name = 'ชาไทย'
    )
    else '[]'::jsonb
  end
)
from public.messages m
where m.webhook_event_id like 'demo-event-%'
order by m.sent_at;

-- ปิดหน้าต่าง intake ของใบตัวอย่าง (เวลาผ่านไปเกิน 10 วินาทีแล้ว)
-- ใบที่ไม่มีรายการจะได้ fallback จากข้อความต้นฉบับ
-- attach ตั้ง updated_at เป็น now() จึงย้อนเวลาให้หน้าต่างปิดก่อนเรียก finalize
update public.orders
   set updated_at = now() - interval '1 minute'
 where source = 'line';

select public.finalize_received_intake(o.id)
from public.orders o
where o.source = 'line';
