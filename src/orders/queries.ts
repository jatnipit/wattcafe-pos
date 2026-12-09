import type { SupabaseClient } from "@supabase/supabase-js";

import type { BoardMessage } from "@/src/messages/queries";
import {
  type PaymentHistoryEntry,
  type PaymentInfo,
  type PaymentMethod,
  type PaymentStatus,
  unpaidPayment,
} from "@/src/orders/payment";

export type BoardOrderItem = {
  id: string;
  name: string;
  quantity: number;
  /** null = รายการที่ร้านเพิ่มเองแต่ยังไม่กรอกราคา (เติมตอนยืนยัน) */
  unitPrice: number | null;
  lineTotal: number | null;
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
  /** true = ข้อความนี้ไม่ได้ระบุเมนูที่ระบบรู้จัก */
  unmatched: boolean;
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
  intake_unmatched: boolean;
};

type OrderItemRow = {
  id: string;
  order_id: string;
  menu_id?: string | null;
  message_id?: string | null;
  name: string;
  quantity: number;
  unit_price: number | null;
  line_total: number | null;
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
      "id, order_number, status, sender_line_user_id, created_at, " +
        "last_message_at, intake_unmatched",
    )
    .is("deleted_at", null)
    // ใบร่างเป็นของ flow เก่า ไม่ขึ้นกระดานอีก (ticket 02 / ADR-0010)
    .neq("status", "draft")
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
      total: items.reduce((sum, item) => sum + (item.lineTotal ?? 0), 0),
      unmatched: order.intake_unmatched,
      items,
      messages: messagesByOrder.get(order.id) ?? [],
    };
  });
}

export type EditableOrderItem = {
  id: string;
  menuId: string | null;
  messageId: string | null;
  name: string;
  quantity: number;
  unitPrice: number | null;
  lineTotal: number | null;
  options: string[];
};

export type OrderHistoryEntry = {
  id: string;
  fromStatus: string;
  toStatus: string;
  changedBy: string | null;
  changedByName: string | null;
  reason: string | null;
  changedAt: string;
};

export type EditableOrder = {
  id: string;
  orderNumber: string;
  status: string;
  source: string;
  version: number;
  customerName: string | null;
  note: string | null;
  createdAt: string;
  confirmedAt: string | null;
  deliveredAt: string | null;
  cancelledAt: string | null;
  cancelledReason: string | null;
  lastMessageAt: string | null;
  /** true = ข้อความนี้ไม่ได้ระบุเมนูที่ระบบรู้จัก */
  unmatched: boolean;
  items: EditableOrderItem[];
  messages: BoardMessage[];
  history: OrderHistoryEntry[];
  payment: PaymentInfo;
  paymentHistory: PaymentHistoryEntry[];
};

export type MenuChoice = {
  id: string;
  name: string;
  basePrice: number;
  isAvailable: boolean;
};

type EditableOrderRow = {
  id: string;
  order_number: string;
  status: string;
  source: string;
  version: number;
  customer_name: string | null;
  note: string | null;
  created_at: string;
  confirmed_at: string | null;
  delivered_at: string | null;
  cancelled_at: string | null;
  cancelled_reason: string | null;
  last_message_at: string | null;
  intake_unmatched: boolean;
};

type HistoryRow = {
  id: string;
  from_status: string;
  to_status: string;
  changed_by: string | null;
  reason: string | null;
  changed_at: string;
};

type ActorRow = {
  id: string;
  display_name: string;
};

type PaymentRow = {
  status: string;
  method: string | null;
  paid_at: string | null;
  amount_received: number | null;
  transfer_reference: string | null;
};

type PaymentHistoryRow = {
  id: string;
  from_status: string;
  to_status: string;
  method: string | null;
  paid_at: string | null;
  amount_received: number | null;
  transfer_reference: string | null;
  changed_by: string | null;
  changed_at: string;
};

type EditItemRow = {
  id: string;
  menu_id: string | null;
  message_id: string | null;
  name: string;
  quantity: number;
  unit_price: number | null;
  line_total: number | null;
  options_snapshot: unknown;
};

type MenuChoiceRow = {
  id: string;
  name: string;
  base_price: number;
  is_available: boolean;
};

/**
 * ข้อมูลสำหรับหน้าจอแก้ไข/ยืนยันออเดอร์
 *
 * คืน null เมื่อไม่พบหรือใบนั้นอยู่ในถังขยะแล้ว เพื่อให้หน้าจอตอบ 404
 */
export async function getOrderForEdit(
  client: SupabaseClient,
  orderId: string,
): Promise<EditableOrder | null> {
  const { data: orderData, error: orderError } = await client
    .from("orders")
    .select(
      "id, order_number, status, source, version, customer_name, note, " +
        "created_at, confirmed_at, delivered_at, " +
        "cancelled_at, cancelled_reason, last_message_at, intake_unmatched",
    )
    .eq("id", orderId)
    .is("deleted_at", null)
    .maybeSingle();

  if (orderError) throw orderError;
  if (!orderData) return null;

  const order = orderData as unknown as EditableOrderRow;

  const [
    itemsResult,
    messagesResult,
    historyResult,
    paymentResult,
    paymentHistoryResult,
  ] = await Promise.all([
    client
      .from("order_items")
      .select(
        "id, menu_id, message_id, name, quantity, unit_price, line_total, " +
          "options_snapshot",
      )
      .eq("order_id", order.id)
      .order("created_at", { ascending: true }),
    client
      .from("messages")
      .select("id, order_id, body, sent_at, received_at, sender_line_user_id")
      .eq("order_id", order.id)
      .order("sent_at", { ascending: true }),
    client
      .from("order_status_history")
      .select("id, from_status, to_status, changed_by, reason, changed_at")
      .eq("order_id", order.id)
      .order("changed_at", { ascending: true }),
    client
      .from("payment")
      .select(
        "status, method, paid_at, amount_received, transfer_reference",
      )
      .eq("order_id", order.id)
      .maybeSingle(),
    client
      .from("payment_history")
      .select(
        "id, from_status, to_status, method, paid_at, amount_received, " +
          "transfer_reference, changed_by, changed_at",
      )
      .eq("order_id", order.id)
      .order("changed_at", { ascending: true }),
  ]);

  if (itemsResult.error) throw itemsResult.error;
  if (messagesResult.error) throw messagesResult.error;
  if (historyResult.error) throw historyResult.error;
  if (paymentResult.error) throw paymentResult.error;
  if (paymentHistoryResult.error) throw paymentHistoryResult.error;

  const historyRows = (historyResult.data ?? []) as unknown as HistoryRow[];
  const paymentRow = (paymentResult.data ?? null) as unknown as
    | PaymentRow
    | null;
  const paymentHistoryRows = (paymentHistoryResult.data ??
    []) as unknown as PaymentHistoryRow[];
  const actorIds = [
    ...new Set(
      [...historyRows, ...paymentHistoryRows]
        .map((row) => row.changed_by)
        .filter((id): id is string => id !== null),
    ),
  ];

  const actorNames = new Map<string, string>();

  if (actorIds.length > 0) {
    const { data: actorData, error: actorError } = await client
      .from("users")
      .select("id, display_name")
      .in("id", actorIds);

    if (actorError) throw actorError;

    for (const actor of (actorData ?? []) as unknown as ActorRow[]) {
      actorNames.set(actor.id, actor.display_name);
    }
  }

  return {
    id: order.id,
    orderNumber: order.order_number,
    status: order.status,
    source: order.source,
    version: order.version,
    customerName: order.customer_name,
    note: order.note,
    createdAt: order.created_at,
    confirmedAt: order.confirmed_at,
    deliveredAt: order.delivered_at,
    cancelledAt: order.cancelled_at,
    cancelledReason: order.cancelled_reason,
    lastMessageAt: order.last_message_at,
    unmatched: order.intake_unmatched,
    items: ((itemsResult.data ?? []) as unknown as EditItemRow[]).map(
      (row) => ({
        id: row.id,
        menuId: row.menu_id,
        messageId: row.message_id,
        name: row.name,
        quantity: row.quantity,
        unitPrice: row.unit_price,
        lineTotal: row.line_total,
        options: optionNames(row.options_snapshot),
      }),
    ),
    messages: ((messagesResult.data ?? []) as unknown as MessageRow[]).map(
      (row) => ({
        id: row.id,
        body: row.body,
        sentAt: row.sent_at,
        receivedAt: row.received_at,
        senderLineUserId: row.sender_line_user_id,
      }),
    ),
    history: historyRows.map((row) => ({
      id: row.id,
      fromStatus: row.from_status,
      toStatus: row.to_status,
      changedBy: row.changed_by,
      changedByName: row.changed_by
        ? (actorNames.get(row.changed_by) ?? null)
        : null,
      reason: row.reason,
      changedAt: row.changed_at,
    })),
    payment: paymentRow
      ? {
          status: paymentRow.status as PaymentStatus,
          method: paymentRow.method as PaymentMethod | null,
          paidAt: paymentRow.paid_at,
          amountReceived: paymentRow.amount_received,
          transferReference: paymentRow.transfer_reference,
        }
      : unpaidPayment,
    paymentHistory: paymentHistoryRows.map((row) => ({
      id: row.id,
      fromStatus: row.from_status as PaymentStatus,
      toStatus: row.to_status as PaymentStatus,
      method: row.method as PaymentMethod | null,
      paidAt: row.paid_at,
      amountReceived: row.amount_received,
      transferReference: row.transfer_reference,
      changedBy: row.changed_by,
      changedByName: row.changed_by
        ? (actorNames.get(row.changed_by) ?? null)
        : null,
      changedAt: row.changed_at,
    })),
  };
}

/** เมนูทั้งหมดสำหรับตัวเลือกในหน้าจอแก้ไข (รวมที่ปิดขายเพื่อให้เห็นบริบท) */
export async function listMenuChoices(
  client: SupabaseClient,
): Promise<MenuChoice[]> {
  const { data, error } = await client
    .from("menus")
    .select("id, name, base_price, is_available")
    .order("name", { ascending: true });

  if (error) throw error;

  return ((data ?? []) as unknown as MenuChoiceRow[]).map((row) => ({
    id: row.id,
    name: row.name,
    basePrice: row.base_price,
    isAvailable: row.is_available,
  }));
}

export type TrashedOrder = {
  id: string;
  orderNumber: string;
  status: string;
  deletedAt: string;
  createdAt: string;
  itemCount: number;
  total: number;
};

type TrashedOrderRow = {
  id: string;
  order_number: string;
  status: string;
  deleted_at: string;
  created_at: string;
};

/**
 * ใบที่อยู่ในถังขยะ เรียงจากที่เพิ่งลบล่าสุด
 *
 * ถังขยะแยกจากกระดานหลักและไม่ถูกนับยอดขาย เพราะทั้งสองที่กรอง
 * `deleted_at is null` เหมือนกัน
 */
export async function listTrashedOrders(
  client: SupabaseClient,
): Promise<TrashedOrder[]> {
  const { data, error } = await client
    .from("orders")
    .select("id, order_number, status, deleted_at, created_at")
    .not("deleted_at", "is", null)
    .order("deleted_at", { ascending: false });

  if (error) throw error;

  const orders = (data ?? []) as unknown as TrashedOrderRow[];
  if (orders.length === 0) return [];

  const { data: itemData, error: itemError } = await client
    .from("order_items")
    .select("order_id, line_total")
    .in(
      "order_id",
      orders.map((order) => order.id),
    );

  if (itemError) throw itemError;

  const totals = new Map<string, { count: number; total: number }>();

  for (const item of (itemData ?? []) as unknown as {
    order_id: string;
    line_total: number | null;
  }[]) {
    const current = totals.get(item.order_id) ?? { count: 0, total: 0 };
    current.count += 1;
    current.total += item.line_total ?? 0;
    totals.set(item.order_id, current);
  }

  return orders.map((order) => {
    const summary = totals.get(order.id) ?? { count: 0, total: 0 };

    return {
      id: order.id,
      orderNumber: order.order_number,
      status: order.status,
      deletedAt: order.deleted_at,
      createdAt: order.created_at,
      itemCount: summary.count,
      total: summary.total,
    };
  });
}
