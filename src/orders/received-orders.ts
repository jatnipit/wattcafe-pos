import type { SupabaseClient } from "@supabase/supabase-js";

import {
  MAX_ORDER_LIST_BUBBLES,
  type CustomerMessage,
  type OrderCard,
} from "@/src/line/received-orders";

type OrderRow = {
  id: string;
  order_number: string;
  version: number;
  intake_unmatched: boolean;
  created_at: string;
};

type ItemRow = {
  order_id: string;
  line_total: number | null;
  intake_fallback: boolean;
};

type MessageRow = CustomerMessage & {
  order_id: string | null;
};

/**
 * ออเดอร์ที่ไม่ถูกลบตามสถานะที่ขอ เรียงเก่าสุดก่อน
 *
 * คำสั่ง `รายการออเดอร์` / `รายการกำลังส่ง` แสดงได้ไม่เกิน 5 บับเบิล (ออเดอร์
 * ไม่เกิน 5 ใบแสดงครบ เกินนั้น 4 ใบพร้อมบับเบิลสรุป) การ์ดจึงพกข้อความลูกค้า
 * แทนรายละเอียดรายการ ส่วนสถานะการชำระเงินดูบนกระดานเว็บเท่านั้น จึงไม่ต้อง
 * ดึงตาราง payment ในเส้นทางนี้
 */
async function listOrdersForLine(
  client: SupabaseClient,
  status: "received" | "delivering",
): Promise<OrderCard[]> {
  const { data: orderData, error: orderError } = await client
    .from("orders")
    .select("id, order_number, version, intake_unmatched, created_at")
    .is("deleted_at", null)
    .eq("status", status)
    .order("created_at", { ascending: true })
    .limit(200);

  if (orderError) throw orderError;

  const orders = (orderData ?? []) as unknown as OrderRow[];
  if (orders.length === 0) return [];

  // การ์ดแสดงได้ไม่เกินห้าใบ ส่วนที่เหลือมีบทบาทแค่ทำให้รู้จำนวน "อีก N ใบ"
  // จึงดึงรายการและข้อความเฉพาะใบที่จะถูกวาดจริง ไม่ใช่ทั้ง 200 ใบ
  const renderedOrders = orders.slice(0, MAX_ORDER_LIST_BUBBLES);
  const orderIds = renderedOrders.map((order) => order.id);

  const [itemsResult, messagesResult] = await Promise.all([
    client
      .from("order_items")
      .select("order_id, line_total, intake_fallback")
      .in("order_id", orderIds),
    client
      .from("messages")
      .select("order_id, body")
      .in("order_id", orderIds)
      .order("sent_at", { ascending: true }),
  ]);

  if (itemsResult.error) throw itemsResult.error;
  if (messagesResult.error) throw messagesResult.error;

  const itemCountByOrder = new Map<string, number>();
  const totalByOrder = new Map<string, number>();

  for (const item of (itemsResult.data ?? []) as unknown as ItemRow[]) {
    // แถว fallback คือรายการที่ระบบเดาจากข้อความต้นฉบับ ไม่ใช่เมนูที่จับได้
    if (!item.intake_fallback) {
      itemCountByOrder.set(
        item.order_id,
        (itemCountByOrder.get(item.order_id) ?? 0) + 1,
      );
    }

    totalByOrder.set(
      item.order_id,
      (totalByOrder.get(item.order_id) ?? 0) + (item.line_total ?? 0),
    );
  }

  const messagesByOrder = new Map<string, CustomerMessage[]>();
  for (const message of (messagesResult.data ?? []) as unknown as MessageRow[]) {
    if (!message.order_id) continue;

    const list = messagesByOrder.get(message.order_id) ?? [];
    list.push({ body: message.body });
    messagesByOrder.set(message.order_id, list);
  }

  return orders.map((order) => ({
    id: order.id,
    orderNumber: order.order_number,
    version: order.version,
    total: totalByOrder.get(order.id) ?? 0,
    createdAt: order.created_at,
    unmatched: order.intake_unmatched,
    itemCount: itemCountByOrder.get(order.id) ?? 0,
    messages: messagesByOrder.get(order.id) ?? [],
  }));
}

export function listReceivedOrdersForLine(
  client: SupabaseClient,
): Promise<OrderCard[]> {
  return listOrdersForLine(client, "received");
}

export function listDeliveringOrdersForLine(
  client: SupabaseClient,
): Promise<OrderCard[]> {
  return listOrdersForLine(client, "delivering");
}
