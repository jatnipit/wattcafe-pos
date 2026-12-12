import postgres from "postgres";

export type TestSql = ReturnType<typeof postgres>;

export function createTestSql(): TestSql {
  return postgres(process.env.DATABASE_URL as string, {
    max: 1,
    onnotice: () => {},
  });
}

/**
 * ล้างข้อมูลระหว่างเทสต์ ไม่แตะ schema
 *
 * seed.sql ถูก truncate ด้วย ซึ่งไม่กระทบเทสต์เพราะทุกเทสต์สร้างข้อมูลเอง
 * ส่วนแคตตาล็อกเมนูมาจาก migration จึงเก็บไว้และคืนค่าที่เทสต์อาจแก้
 * (ปิดเมนู/ปิดค่าตัวเลือก) ให้พร้อมใช้ทุกเทสต์
 */
export async function resetData(sql: TestSql): Promise<void> {
  await sql`
    truncate table
      public.purge_runs,
      public.payment_history,
      public.payment,
      public.order_items,
      public.orders,
      public.order_counters,
      public.messages,
      public.webhook_events,
      public.customers,
      public.line_link_attempts,
      public.line_link_codes,
      public.users
    restart identity cascade
  `;

  await sql`update public.menus set is_available = true`;
  await sql`update public.option_values set is_active = true`;
}
