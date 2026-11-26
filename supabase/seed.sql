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
  ('demo-event-0002', 'Udemo00000000000000000000000001', 'ชาไทยเย็น หวานน้อย 1 แก้ว', now() - interval '11 minutes'),
  ('demo-event-0003', 'Udemo00000000000000000000000001', 'ส่งบ้านเลขที่ 42 หมู่ 5 นะคะ', now() - interval '4 minutes')
on conflict (webhook_event_id) do nothing;
