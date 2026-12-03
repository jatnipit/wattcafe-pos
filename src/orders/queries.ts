import type { SupabaseClient } from "@supabase/supabase-js";

import type { BoardMessage } from "@/src/messages/queries";

export type BoardOrderItem = {
  id: string;
  name: string;
  quantity: number;
  unitPrice: number;
  lineTotal: number;
  options: string[];
};

export type BoardOrder = {
  id: string;
  orderNumber: string;
  status: string;
  senderLineUserId: string | null;
  createdAt: string;
  lastMessageAt: string | null;
  total: number;
  items: BoardOrderItem[];
  messages: BoardMessage[];
};

type OrderRow = {
  id: string;
  order_number: string;
  status: string;
  sender_line_user_id: string | null;
  created_at: string;
  last_message_at: string | null;
};

type OrderItemRow = {
  id: string;
  order_id: string;
  name: string;
  quantity: number;
  unit_price: number;
  line_total: number;
  options_snapshot: unknown;
};

type MessageRow = {
  id: string;
  order_id: string | null;
  body: string;
  sent_at: string;
  received_at: string;
  sender_line_user_id: string;
};

function optionNames(snapshot: unknown): string[] {
  if (!Array.isArray(snapshot)) return [];

  return snapshot.flatMap((option) => {
    if (typeof option !== "object" || option === null) return [];
    const name = (option as { name?: unknown }).name;
    return typeof name === "string" ? [name] : [];
  });
}

/**
 * ออเดอร์ล่าสุดสำหรับกระดาน พร้อมข้อความต้นฉบับและรายการที่เสนอ
 *
 * ข้อความทุกข้อความของใบถูกเรียงตามเวลาที่ LINE ส่ง (sent_at) ไม่ใช่เวลาที่รับ
 * เพื่อให้ร้านอ่านลำดับที่ลูกค้าพิมพ์จริง
 */
export async function listRecentOrders(
  client: SupabaseClient,
  limit = 50,
): Promise<BoardOrder[]> {
  const { data: orderData, error: orderError } = await client
    .from("orders")
    .select(
      "id, order_number, status, sender_line_user_id, created_at, last_message_at",
    )
    .order("last_message_at", { ascending: false, nullsFirst: false })
    .limit(limit);

  if (orderError) throw orderError;

  const orders = (orderData ?? []) as unknown as OrderRow[];
  if (orders.length === 0) return [];

  const orderIds = orders.map((order) => order.id);

  const [itemsResult, messagesResult] = await Promise.all([
    client
      .from("order_items")
      .select(
        "id, order_id, name, quantity, unit_price, line_total, options_snapshot",
      )
      .in("order_id", orderIds)
      .order("created_at", { ascending: true }),
    client
      .from("messages")
      .select(
        "id, order_id, body, sent_at, received_at, sender_line_user_id",
      )
      .in("order_id", orderIds)
      .order("sent_at", { ascending: true }),
  ]);

  if (itemsResult.error) throw itemsResult.error;
  if (messagesResult.error) throw messagesResult.error;

  const itemsByOrder = new Map<string, BoardOrderItem[]>();
  for (const row of (itemsResult.data ?? []) as unknown as OrderItemRow[]) {
    const list = itemsByOrder.get(row.order_id) ?? [];
    list.push({
      id: row.id,
      name: row.name,
      quantity: row.quantity,
      unitPrice: row.unit_price,
      lineTotal: row.line_total,
      options: optionNames(row.options_snapshot),
    });
    itemsByOrder.set(row.order_id, list);
  }

  const messagesByOrder = new Map<string, BoardMessage[]>();
  for (const row of (messagesResult.data ?? []) as unknown as MessageRow[]) {
    if (!row.order_id) continue;
    const list = messagesByOrder.get(row.order_id) ?? [];
    list.push({
      id: row.id,
      body: row.body,
      sentAt: row.sent_at,
      receivedAt: row.received_at,
      senderLineUserId: row.sender_line_user_id,
    });
    messagesByOrder.set(row.order_id, list);
  }

  return orders.map((order) => {
    const items = itemsByOrder.get(order.id) ?? [];

    return {
      id: order.id,
      orderNumber: order.order_number,
      status: order.status,
      senderLineUserId: order.sender_line_user_id,
      createdAt: order.created_at,
      lastMessageAt: order.last_message_at,
      total: items.reduce((sum, item) => sum + item.lineTotal, 0),
      items,
      messages: messagesByOrder.get(order.id) ?? [],
    };
  });
}
