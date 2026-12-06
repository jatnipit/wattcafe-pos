import type { SupabaseClient } from "@supabase/supabase-js";

import type { PaymentMethod, PaymentStatus } from "@/src/orders/payment";

/**
 * รายงานยอดขายรายวันแบบตัวเลขคร่าว ๆ
 *
 * - ยอดขายนับจากออเดอร์ที่ชำระแล้วและไม่ถูกยกเลิก โดยยึดวันของ `paid_at`
 *   ในเขตเวลา Asia/Bangkok (ADR-0001)
 * - รายการที่แสดงเป็น snapshot ใน `order_items` จึงไม่เปลี่ยนเมื่อแก้ราคาเมนู
 * - ออเดอร์ร่าง ออเดอร์ในถังขยะ ออเดอร์ยกเลิก และออเดอร์ที่ชำระวันอื่น
 *   ถูกแยกออกจากยอดขายอย่างชัดเจน
 */

export const reportStatuses = [
  "draft",
  "received",
  "preparing",
  "delivering",
  "delivered",
  "cancelled",
] as const;

export type ReportStatus = (typeof reportStatuses)[number];

export function isReportStatus(value: unknown): value is ReportStatus {
  return (
    typeof value === "string" &&
    (reportStatuses as readonly string[]).includes(value)
  );
}

const BANGKOK_TIME_ZONE = "Asia/Bangkok";
const DAY_MS = 24 * 60 * 60 * 1000;
const DATE_PATTERN = /^\d{4}-\d{2}-\d{2}$/;

const bangkokDateFormatter = new Intl.DateTimeFormat("en-US", {
  timeZone: BANGKOK_TIME_ZONE,
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
});

function formatBangkokDate(value: Date): string {
  const parts = bangkokDateFormatter.formatToParts(value);
  const year = parts.find((part) => part.type === "year")?.value;
  const month = parts.find((part) => part.type === "month")?.value;
  const day = parts.find((part) => part.type === "day")?.value;

  if (!year || !month || !day) return "";
  return `${year}-${month}-${day}`;
}

/** วันที่วันนี้ในเขตเวลา Asia/Bangkok รูปแบบ YYYY-MM-DD */
export function todayInBangkok(now: Date = new Date()): string {
  return formatBangkokDate(now);
}

export type BangkokDayRange = {
  startIso: string;
  endIso: string;
};

/**
 * ขอบเขตของวันในเขตเวลา Asia/Bangkok เป็นช่วง [start, end)
 *
 * ไทยไม่มีเวลาออมแสง จึงบวก 24 ชั่วโมงได้ตรง ๆ
 * คืน null เมื่อรูปแบบผิดหรือเป็นวันที่ที่ไม่มีจริง เช่น 2026-02-30
 */
export function bangkokDayRange(date: string): BangkokDayRange | null {
  if (!DATE_PATTERN.test(date)) return null;

  const start = new Date(`${date}T00:00:00+07:00`);
  if (Number.isNaN(start.getTime())) return null;
  if (formatBangkokDate(start) !== date) return null;

  return {
    startIso: start.toISOString(),
    endIso: new Date(start.getTime() + DAY_MS).toISOString(),
  };
}

export class InvalidReportDateError extends Error {
  constructor(date: string) {
    super(`วันที่ "${date}" ไม่ถูกต้อง ต้องอยู่ในรูปแบบ YYYY-MM-DD`);
    this.name = "InvalidReportDateError";
  }
}

export type ReportOrderItem = {
  id: string;
  name: string;
  quantity: number;
  unitPrice: number | null;
  lineTotal: number | null;
  options: string[];
};

export type ReportOrder = {
  id: string;
  orderNumber: string;
  status: string;
  createdAt: string;
  paidAt: string | null;
  total: number;
  paymentStatus: PaymentStatus;
  paymentMethod: PaymentMethod | null;
  /** true เฉพาะใบที่อยู่ในยอดขายของวันนี้ */
  countsTowardSales: boolean;
  inTrash: boolean;
  items: ReportOrderItem[];
};

export type DailyReportSummary = {
  salesTotal: number;
  salesOrderCount: number;
  cancelledPaidTotal: number;
  cancelledPaidCount: number;
  /** ออเดอร์ที่สั่งวันนี้แต่ยังไม่ถูกนับในยอดของวันนี้ */
  draftCount: number;
  trashedCount: number;
  unpaidConfirmedCount: number;
  paidOtherDayCount: number;
  cancelledUnpaidCount: number;
};

export type DailyReport = {
  date: string;
  timeZone: "Asia/Bangkok";
  generatedAt: string;
  summary: DailyReportSummary;
  /** ชำระวันนี้และไม่ถูกยกเลิก — อธิบายยอดขายรวม */
  sales: ReportOrder[];
  /** ชำระวันนี้แต่ถูกยกเลิก — แสดงแยกและไม่นับยอด */
  cancelled: ReportOrder[];
  /** สั่งวันนี้แต่ไม่ได้อยู่ในยอดขายของวันนี้ */
  other: ReportOrder[];
};

type ReportOrderRow = {
  id: string;
  order_number: string;
  status: string;
  created_at: string;
  deleted_at: string | null;
};

type ReportPaymentRow = {
  order_id: string;
  status: string;
  method: string | null;
  paid_at: string | null;
};

type ReportItemRow = {
  id: string;
  order_id: string;
  name: string;
  quantity: number;
  unit_price: number | null;
  line_total: number | null;
  options_snapshot: unknown;
};

type PaidOnDayRow = {
  order_id: string;
};

function optionNames(snapshot: unknown): string[] {
  if (!Array.isArray(snapshot)) return [];

  return snapshot.flatMap((option) => {
    if (typeof option !== "object" || option === null) return [];
    const name = (option as { name?: unknown }).name;
    return typeof name === "string" ? [name] : [];
  });
}

function compareIso(a: string | null, b: string | null): number {
  if (a === b) return 0;
  if (a === null) return 1;
  if (b === null) return -1;
  return new Date(a).getTime() - new Date(b).getTime();
}

function matchesStatus(
  order: ReportOrder,
  status: ReportStatus | null | undefined,
): boolean {
  return !status || order.status === status;
}

/**
 * โหลดรายงานของวันหนึ่งจากฐานข้อมูลจริง
 *
 * คืนทั้งยอดขาย (ตามวันชำระ) และรายการออเดอร์ที่เกี่ยวข้อง เพื่อให้หน้าเว็บ
 * อธิบายได้ว่าอะไรถูกนับและอะไรไม่ถูกนับ
 */
export async function getDailyReport(
  client: SupabaseClient,
  options: { date: string; status?: ReportStatus | null },
): Promise<DailyReport> {
  const range = bangkokDayRange(options.date);
  if (!range) throw new InvalidReportDateError(options.date);

  const [paidResult, createdResult] = await Promise.all([
    client
      .from("payment")
      .select("order_id")
      .eq("status", "paid")
      .gte("paid_at", range.startIso)
      .lt("paid_at", range.endIso),
    client
      .from("orders")
      .select("id, order_number, status, created_at, deleted_at")
      .gte("created_at", range.startIso)
      .lt("created_at", range.endIso)
      .order("created_at", { ascending: true }),
  ]);

  if (paidResult.error) throw paidResult.error;
  if (createdResult.error) throw createdResult.error;

  const paidOrderIds = new Set(
    ((paidResult.data ?? []) as unknown as PaidOnDayRow[]).map(
      (row) => row.order_id,
    ),
  );
  const createdOrders = (createdResult.data ??
    []) as unknown as ReportOrderRow[];
  const createdIds = new Set(createdOrders.map((row) => row.id));
  const missingIds = [...paidOrderIds].filter((id) => !createdIds.has(id));

  const orderRows = [...createdOrders];

  if (missingIds.length > 0) {
    const { data, error } = await client
      .from("orders")
      .select("id, order_number, status, created_at, deleted_at")
      .in("id", missingIds);

    if (error) throw error;
    orderRows.push(...((data ?? []) as unknown as ReportOrderRow[]));
  }

  const orderIds = orderRows.map((row) => row.id);

  let itemRows: ReportItemRow[] = [];
  let paymentRows: ReportPaymentRow[] = [];

  if (orderIds.length > 0) {
    const [itemsResult, paymentsResult] = await Promise.all([
      client
        .from("order_items")
        .select(
          "id, order_id, name, quantity, unit_price, line_total, " +
            "options_snapshot",
        )
        .in("order_id", orderIds)
        .order("created_at", { ascending: true }),
      client
        .from("payment")
        .select("order_id, status, method, paid_at")
        .in("order_id", orderIds),
    ]);

    if (itemsResult.error) throw itemsResult.error;
    if (paymentsResult.error) throw paymentsResult.error;

    itemRows = (itemsResult.data ?? []) as unknown as ReportItemRow[];
    paymentRows = (paymentsResult.data ?? []) as unknown as ReportPaymentRow[];
  }

  const itemsByOrder = new Map<string, ReportOrderItem[]>();
  for (const row of itemRows) {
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

  const paymentByOrder = new Map<string, ReportPaymentRow>();
  for (const row of paymentRows) {
    paymentByOrder.set(row.order_id, row);
  }

  const salesAll: ReportOrder[] = [];
  const cancelledAll: ReportOrder[] = [];
  const otherAll: ReportOrder[] = [];

  for (const row of orderRows) {
    const payment = paymentByOrder.get(row.id);
    const paymentStatus: PaymentStatus =
      payment?.status === "paid" ? "paid" : "unpaid";
    const paidAt = paymentStatus === "paid" ? (payment?.paid_at ?? null) : null;
    const items = itemsByOrder.get(row.id) ?? [];
    const inTrash = row.deleted_at !== null;
    const paidOnDay = paidOrderIds.has(row.id) && paymentStatus === "paid";

    const order: ReportOrder = {
      id: row.id,
      orderNumber: row.order_number,
      status: row.status,
      createdAt: row.created_at,
      paidAt,
      total: items.reduce((sum, item) => sum + (item.lineTotal ?? 0), 0),
      paymentStatus,
      paymentMethod:
        paymentStatus === "paid"
          ? ((payment?.method as PaymentMethod | null) ?? null)
          : null,
      countsTowardSales: paidOnDay && !inTrash && row.status !== "cancelled",
      inTrash,
      items,
    };

    if (order.countsTowardSales) {
      salesAll.push(order);
    } else if (paidOnDay && !inTrash && row.status === "cancelled") {
      cancelledAll.push(order);
    } else if (createdIds.has(row.id)) {
      otherAll.push(order);
    }
  }

  salesAll.sort((a, b) => compareIso(a.paidAt, b.paidAt));
  cancelledAll.sort((a, b) => compareIso(a.paidAt, b.paidAt));
  otherAll.sort((a, b) => compareIso(a.createdAt, b.createdAt));

  const summary: DailyReportSummary = {
    salesTotal: salesAll.reduce((sum, order) => sum + order.total, 0),
    salesOrderCount: salesAll.length,
    cancelledPaidTotal: cancelledAll.reduce(
      (sum, order) => sum + order.total,
      0,
    ),
    cancelledPaidCount: cancelledAll.length,
    draftCount: otherAll.filter(
      (order) => !order.inTrash && order.status === "draft",
    ).length,
    trashedCount: otherAll.filter((order) => order.inTrash).length,
    unpaidConfirmedCount: otherAll.filter(
      (order) =>
        !order.inTrash &&
        order.status !== "draft" &&
        order.status !== "cancelled" &&
        order.paymentStatus !== "paid",
    ).length,
    paidOtherDayCount: otherAll.filter(
      (order) =>
        !order.inTrash &&
        order.status !== "draft" &&
        order.status !== "cancelled" &&
        order.paymentStatus === "paid",
    ).length,
    cancelledUnpaidCount: otherAll.filter(
      (order) => !order.inTrash && order.status === "cancelled",
    ).length,
  };

  return {
    date: options.date,
    timeZone: BANGKOK_TIME_ZONE,
    generatedAt: new Date().toISOString(),
    summary,
    sales: salesAll.filter((order) => matchesStatus(order, options.status)),
    cancelled: cancelledAll.filter((order) =>
      matchesStatus(order, options.status),
    ),
    other: otherAll.filter((order) => matchesStatus(order, options.status)),
  };
}
