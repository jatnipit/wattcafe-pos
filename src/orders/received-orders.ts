import type { SupabaseClient } from "@supabase/supabase-js";

import type { OrderCard } from "@/src/line/received-orders";
import type { PaymentStatus } from "@/src/orders/payment";

type OrderRow = {
  id: string;
  order_number: string;
  version: number;
  intake_unmatched: boolean;
};

type ItemRow = {
  order_id: string;
  name: string;
  quantity: number;
  line_total: number | null;
};

type PaymentRow = {
  order_id: string;
  status: string;
};

/**
 * ออเดอร์ที่ไม่ถูกลบตามสถานะที่ขอ เรียงเก่าสุดก่อน
 *
 * คำสั่ง `รายการออเดอร์` / `รายการกำลังส่ง` แสดงได้สูงสุด 11 ใบและสรุปที่เหลือ
 * จึงไม่ต้องดึงข้อความลูกค้าหรือรายละเอียดเต็มของออเดอร์
 */
async function listOrdersForLine(
  client: SupabaseClient,
  status: "received" | "delivering",
): Promise<OrderCard[]> {
  const { data: orderData, error: orderError } = await client
    .from("orders")
    .select("id, order_number, version, intake_unmatched")
    .is("deleted_at", null)
    .eq("status", status)
    .order("created_at", { ascending: true })
    .limit(200);

  if (orderError) throw orderError;

  const orders = (orderData ?? []) as unknown as OrderRow[];
  if (orders.length === 0) return [];

  const orderIds = orders.map((order) => order.id);

  const [itemsResult, paymentResult] = await Promise.all([
    client
      .from("order_items")
      .select("order_id, name, quantity, line_total")
      .in("order_id", orderIds)
      .order("created_at", { ascending: true }),
    client.from("payment").select("order_id, status").in("order_id", orderIds),
  ]);

  if (itemsResult.error) throw itemsResult.error;
  if (paymentResult.error) throw paymentResult.error;

  const itemsByOrder = new Map<string, { name: string; quantity: number }[]>();
  const totalByOrder = new Map<string, number>();

  for (const item of (itemsResult.data ?? []) as unknown as ItemRow[]) {
    const list = itemsByOrder.get(item.order_id) ?? [];
    list.push({ name: item.name, quantity: item.quantity });
    itemsByOrder.set(item.order_id, list);

    totalByOrder.set(
      item.order_id,
      (totalByOrder.get(item.order_id) ?? 0) + (item.line_total ?? 0),
    );
  }

  const paymentByOrder = new Map<string, PaymentStatus>();
  for (const payment of (paymentResult.data ?? []) as unknown as PaymentRow[]) {
    paymentByOrder.set(payment.order_id, payment.status as PaymentStatus);
  }

  return orders.map((order) => ({
    id: order.id,
    orderNumber: order.order_number,
    version: order.version,
    total: totalByOrder.get(order.id) ?? 0,
    unmatched: order.intake_unmatched,
    paymentStatus: paymentByOrder.get(order.id) ?? "unpaid",
    items: itemsByOrder.get(order.id) ?? [],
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
