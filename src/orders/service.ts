import type { SupabaseClient } from "@supabase/supabase-js";

import {
  type PaymentInfo,
  type PaymentMethod,
  type PaymentStatus,
  unpaidPayment,
} from "@/src/orders/payment";

/**
 * Order Service — สร้าง/แก้/ยืนยันออเดอร์ร่าง
 *
 * การเขียนทุกครั้งอยู่ในฟังก์ชันเดียวในฐานข้อมูล เพื่อให้ "ตรวจ version + เขียน"
 * เกิดในทรานแซกชันเดียวกัน คนที่สองที่ใช้ version เก่าจะไม่ได้แถวกลับมา
 * และข้อมูลของคนแรกไม่ถูกทับ
 *
 * เงินทุกค่าเป็นจำนวนเต็มหน่วยสตางค์เหมือนทั้งระบบ
 */

const MAX_ITEMS = 50;
const MAX_ITEM_NAME_LENGTH = 120;
const MAX_QUANTITY = 99;
const MAX_UNIT_PRICE = 1_000_000;
const MAX_CUSTOMER_NAME_LENGTH = 120;
const MAX_NOTE_LENGTH = 500;
const MAX_TRANSFER_REFERENCE_LENGTH = 120;
const MAX_PAYMENT_AMOUNT = 1_000_000_000;

const UUID_PATTERN =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export type OrderItemOptionInput = {
  name: string;
};

export type OrderItemInput = {
  menuId: string | null;
  messageId: string | null;
  name: string;
  quantity: number;
  /** null = ร้านยังไม่กรอกราคา ระบบจะเติมราคาเริ่มต้นตอนยืนยัน */
  unitPrice: number | null;
  options: OrderItemOptionInput[];
};

export type OrderFieldsInput = {
  customerName: string | null;
  note: string | null;
};

export type SavedOrder = {
  id: string;
  orderNumber: string;
  status: string;
  source: string;
  version: number;
  customerName: string | null;
  note: string | null;
  confirmedAt: string | null;
  deliveredAt: string | null;
  cancelledAt: string | null;
  cancelledReason: string | null;
  deletedAt: string | null;
  createdAt: string;
  /** true = ข้อความต้นทางไม่ได้ระบุเมนูที่ระบบรู้จัก */
  unmatched: boolean;
};

/** ผู้ทำที่ API ได้จาก session ไม่ใช่ค่าที่ client ส่งมา */
export type OrderActor = {
  id: string;
  role: string;
};

/** สถานะปลายทางที่ API รับได้; ฐานข้อมูลเป็นผู้ตัดสินว่าเดินจากสถานะปัจจุบันได้หรือไม่ */
export const TRANSITION_STATUSES = [
  "received",
  "delivering",
  "delivered",
  "cancelled",
] as const;

export type TransitionStatus = (typeof TRANSITION_STATUSES)[number];

export class InvalidOrderError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "InvalidOrderError";
  }
}

export class OrderNotFoundError extends Error {
  constructor(message = "ไม่พบออเดอร์นี้") {
    super(message);
    this.name = "OrderNotFoundError";
  }
}

export class OrderVersionConflictError extends Error {
  constructor(
    message = "ออเดอร์ถูกแก้โดยคนอื่นแล้ว โหลดใหม่ก่อนบันทึก",
  ) {
    super(message);
    this.name = "OrderVersionConflictError";
  }
}

export class OrderNotDraftError extends Error {
  constructor(message = "ออเดอร์นี้ยืนยันแล้วหรือถูกลบ จึงแก้ไม่ได้") {
    super(message);
    this.name = "OrderNotDraftError";
  }
}

export class OrderNotEditableError extends Error {
  constructor(message = "แก้ได้เฉพาะออเดอร์ที่ยังไม่เริ่มส่ง") {
    super(message);
    this.name = "OrderNotEditableError";
  }
}

export class OrderNotDeletableError extends Error {
  constructor(
    message = "ลบได้เฉพาะออเดอร์ที่ยังไม่เริ่มส่ง ใช้การยกเลิกแทน",
  ) {
    super(message);
    this.name = "OrderNotDeletableError";
  }
}

export class OrderNotRestorableError extends Error {
  constructor(message = "กู้คืนได้เฉพาะออเดอร์ที่ยังไม่เริ่มส่ง") {
    super(message);
    this.name = "OrderNotRestorableError";
  }
}

export class OrderNotDeletedError extends Error {
  constructor(message = "ออเดอร์นี้ไม่ได้อยู่ในถังขยะ") {
    super(message);
    this.name = "OrderNotDeletedError";
  }
}

export class InvalidTransitionError extends Error {
  constructor(
    message = "เปลี่ยนสถานะนี้ไม่ได้ ออเดอร์ต้องเดินหน้าทีละขั้นและย้อนกลับไม่ได้",
  ) {
    super(message);
    this.name = "InvalidTransitionError";
  }
}

export class OrderTransitionForbiddenError extends Error {
  constructor(message = "หลังเริ่มส่งแล้ว Staff ยกเลิกไม่ได้ ต้องให้ Super Admin ทำ") {
    super(message);
    this.name = "OrderTransitionForbiddenError";
  }
}

export class CancelReasonRequiredError extends Error {
  constructor(message = "การยกเลิกหลังเริ่มส่งต้องระบุเหตุผล") {
    super(message);
    this.name = "CancelReasonRequiredError";
  }
}

export class OrderNotPayableError extends Error {
  constructor(message = "ออเดอร์ร่างยังบันทึกการชำระเงินไม่ได้ ยืนยันออเดอร์ก่อน") {
    super(message);
    this.name = "OrderNotPayableError";
  }
}

export type OrderWithPayment = {
  order: SavedOrder;
  payment: PaymentInfo;
};

type RawOrder = {
  id: string;
  order_number: string;
  status: string;
  source: string;
  version: number;
  customer_name: string | null;
  note: string | null;
  confirmed_at: string | null;
  delivered_at: string | null;
  cancelled_at: string | null;
  cancelled_reason: string | null;
  deleted_at: string | null;
  created_at: string;
  intake_unmatched: boolean;
};

type WriteOutcome = {
  outcome?: string;
  order?: RawOrder;
  payment?: RawPayment | null;
};

type RawPayment = {
  status: string;
  method: string | null;
  paid_at: string | null;
  amount_received: number | null;
  transfer_reference: string | null;
};

function mapOrder(raw: RawOrder): SavedOrder {
  return {
    id: raw.id,
    orderNumber: raw.order_number,
    status: raw.status,
    source: raw.source,
    version: raw.version,
    customerName: raw.customer_name,
    note: raw.note,
    confirmedAt: raw.confirmed_at,
    deliveredAt: raw.delivered_at,
    cancelledAt: raw.cancelled_at,
    cancelledReason: raw.cancelled_reason,
    deletedAt: raw.deleted_at,
    createdAt: raw.created_at,
    unmatched: raw.intake_unmatched,
  };
}

function mapPayment(raw: RawPayment | null | undefined): PaymentInfo {
  if (!raw) return unpaidPayment;

  return {
    status: raw.status as PaymentStatus,
    method: raw.method as PaymentMethod | null,
    paidAt: raw.paid_at,
    amountReceived: raw.amount_received,
    transferReference: raw.transfer_reference,
  };
}

function optionalText(
  value: unknown,
  field: string,
  maxLength: number,
): string | null {
  if (value === undefined || value === null) return null;

  if (typeof value !== "string") {
    throw new InvalidOrderError(`${field} ต้องเป็นข้อความ`);
  }

  const trimmed = value.trim();
  if (trimmed.length === 0) return null;
  if (trimmed.length > maxLength) {
    throw new InvalidOrderError(`${field} ยาวเกิน ${maxLength} ตัวอักษร`);
  }

  return trimmed;
}

function parseIdentifier(
  value: unknown,
  field: string,
): string | null {
  if (value === undefined || value === null || value === "") return null;

  if (typeof value !== "string" || !UUID_PATTERN.test(value)) {
    throw new InvalidOrderError(`${field} ไม่ถูกต้อง`);
  }

  return value;
}

function parseOptions(value: unknown): OrderItemOptionInput[] {
  if (value === undefined || value === null) return [];

  if (!Array.isArray(value)) {
    throw new InvalidOrderError("options ต้องเป็น array");
  }

  const options: OrderItemOptionInput[] = [];

  for (const raw of value) {
    const name =
      typeof raw === "string"
        ? raw
        : typeof raw === "object" && raw !== null
          ? (raw as { name?: unknown }).name
          : undefined;

    if (typeof name !== "string" || name.trim().length === 0) {
      throw new InvalidOrderError("ชื่อตัวเลือกต้องเป็นข้อความ");
    }

    const trimmed = name.trim();
    if (trimmed.length > 80) {
      throw new InvalidOrderError("ชื่อตัวเลือกยาวเกิน 80 ตัวอักษร");
    }

    options.push({ name: trimmed });
  }

  return options;
}

export function parseOrderItems(input: unknown): OrderItemInput[] {
  if (input === undefined || input === null) return [];

  if (!Array.isArray(input)) {
    throw new InvalidOrderError("items ต้องเป็น array");
  }

  if (input.length > MAX_ITEMS) {
    throw new InvalidOrderError(
      `ออเดอร์หนึ่งใบมีรายการได้ไม่เกิน ${MAX_ITEMS} รายการ`,
    );
  }

  const items: OrderItemInput[] = [];

  for (const [index, raw] of input.entries()) {
    const position = index + 1;

    if (typeof raw !== "object" || raw === null || Array.isArray(raw)) {
      throw new InvalidOrderError(`รายการที่ ${position} ต้องเป็น object`);
    }

    const record = raw as Record<string, unknown>;

    const name =
      typeof record.name === "string" ? record.name.trim() : "";
    if (name.length === 0 || name.length > MAX_ITEM_NAME_LENGTH) {
      throw new InvalidOrderError(
        `ชื่อรายการที่ ${position} ต้องยาว 1–${MAX_ITEM_NAME_LENGTH} ตัวอักษร`,
      );
    }

    const quantity = record.quantity ?? 1;
    if (
      typeof quantity !== "number" ||
      !Number.isInteger(quantity) ||
      quantity < 1 ||
      quantity > MAX_QUANTITY
    ) {
      throw new InvalidOrderError(
        `จำนวนของรายการที่ ${position} ต้องเป็นจำนวนเต็ม 1–${MAX_QUANTITY}`,
      );
    }

    let unitPrice: number | null = null;
    if (
      record.unitPrice !== undefined &&
      record.unitPrice !== null &&
      record.unitPrice !== ""
    ) {
      if (
        typeof record.unitPrice !== "number" ||
        !Number.isInteger(record.unitPrice) ||
        record.unitPrice < 0 ||
        record.unitPrice > MAX_UNIT_PRICE
      ) {
        throw new InvalidOrderError(
          `ราคาของรายการที่ ${position} ต้องเป็นจำนวนเต็ม 0–${MAX_UNIT_PRICE} สตางค์`,
        );
      }
      unitPrice = record.unitPrice;
    }

    items.push({
      menuId: parseIdentifier(record.menuId, `menuId ของรายการที่ ${position}`),
      messageId: parseIdentifier(
        record.messageId,
        `messageId ของรายการที่ ${position}`,
      ),
      name,
      quantity,
      unitPrice,
      options: parseOptions(record.options),
    });
  }

  return items;
}

function parseFields(body: Record<string, unknown>): OrderFieldsInput {
  return {
    customerName: optionalText(
      body.customerName,
      "ชื่อลูกค้า",
      MAX_CUSTOMER_NAME_LENGTH,
    ),
    note: optionalText(body.note, "หมายเหตุ", MAX_NOTE_LENGTH),
  };
}

export function parseVersion(value: unknown): number {
  if (
    typeof value !== "number" ||
    !Number.isInteger(value) ||
    value < 1
  ) {
    throw new InvalidOrderError("version ต้องเป็นจำนวนเต็มตั้งแต่ 1");
  }

  return value;
}

function toRpcItems(items: OrderItemInput[]) {
  return items.map((item) => ({
    menu_id: item.menuId,
    message_id: item.messageId,
    name: item.name,
    quantity: item.quantity,
    unit_price: item.unitPrice,
    options: item.options,
  }));
}

function readOutcome(data: unknown): WriteOutcome {
  if (typeof data !== "object" || data === null) {
    return {};
  }

  return data as WriteOutcome;
}

function unwrap(data: unknown): SavedOrder {
  const result = readOutcome(data);

  if (result.outcome === "not_found") {
    throw new OrderNotFoundError();
  }
  if (result.outcome === "version_conflict") {
    throw new OrderVersionConflictError();
  }
  if (result.outcome === "not_deleted") {
    throw new OrderNotDeletedError();
  }
  if (result.outcome === "not_draft") {
    throw new OrderNotDraftError();
  }
  if (result.outcome === "not_editable") {
    throw new OrderNotEditableError();
  }
  if (result.outcome === "not_deletable") {
    throw new OrderNotDeletableError();
  }
  if (result.outcome === "not_restorable") {
    throw new OrderNotRestorableError();
  }
  if (result.outcome === "invalid_transition") {
    throw new InvalidTransitionError();
  }
  if (result.outcome === "forbidden") {
    throw new OrderTransitionForbiddenError();
  }
  if (result.outcome === "reason_required") {
    throw new CancelReasonRequiredError();
  }
  if (result.outcome !== "ok" || !result.order) {
    throw new Error("คำตอบจากฐานข้อมูลไม่ถูกต้อง");
  }

  return mapOrder(result.order);
}

function unwrapPayment(data: unknown): OrderWithPayment {
  const result = readOutcome(data);

  if (result.outcome === "not_payable") {
    throw new OrderNotPayableError();
  }

  return {
    order: unwrap(data),
    payment: mapPayment(result.payment),
  };
}

/** POST /api/orders — สร้างออเดอร์ร่างเองโดยไม่มีข้อความจากลูกค้า */
export async function createManualOrder(
  service: SupabaseClient,
  body: unknown,
): Promise<SavedOrder> {
  if (typeof body !== "object" || body === null || Array.isArray(body)) {
    throw new InvalidOrderError("body ต้องเป็น object");
  }

  const record = body as Record<string, unknown>;
  const fields = parseFields(record);
  const items = parseOrderItems(record.items);

  const { data, error } = await service.rpc("create_manual_order", {
    p_customer_name: fields.customerName,
    p_note: fields.note,
    p_items: toRpcItems(items),
  });

  if (error) throw error;

  return unwrap(data);
}

/** PATCH /api/orders/:id — แทนที่รายการและข้อมูลหัวใบของออเดอร์ที่ยังไม่เริ่มส่ง */
export async function updateOrder(
  service: SupabaseClient,
  orderId: string,
  body: unknown,
): Promise<SavedOrder> {
  if (typeof body !== "object" || body === null || Array.isArray(body)) {
    throw new InvalidOrderError("body ต้องเป็น object");
  }

  const record = body as Record<string, unknown>;
  const version = parseVersion(record.version);
  const fields = parseFields(record);
  const items = parseOrderItems(record.items);

  const { data, error } = await service.rpc("update_editable_order", {
    p_order_id: orderId,
    p_expected_version: version,
    p_customer_name: fields.customerName,
    p_note: fields.note,
    p_items: toRpcItems(items),
  });

  if (error) throw error;

  return unwrap(data);
}

/** POST /api/orders/:id/confirm — เติมราคาเริ่มต้นและเปลี่ยนเป็น Received */
export async function confirmDraftOrder(
  service: SupabaseClient,
  orderId: string,
  body: unknown,
  actor: OrderActor,
): Promise<SavedOrder> {
  if (typeof body !== "object" || body === null || Array.isArray(body)) {
    throw new InvalidOrderError("body ต้องเป็น object");
  }

  const version = parseVersion((body as Record<string, unknown>).version);

  const { data, error } = await service.rpc("confirm_draft_order", {
    p_order_id: orderId,
    p_expected_version: version,
    p_actor_id: actor.id,
  });

  if (error) throw error;

  return unwrap(data);
}

function parseTransitionStatus(value: unknown): TransitionStatus {
  if (
    typeof value !== "string" ||
    !TRANSITION_STATUSES.includes(value as TransitionStatus)
  ) {
    throw new InvalidOrderError(
      "สถานะปลายทางต้องเป็นสถานะของออเดอร์ที่รู้จัก",
    );
  }

  return value as TransitionStatus;
}

function parseReason(value: unknown): string | null {
  if (value === undefined || value === null) return null;

  if (typeof value !== "string") {
    throw new InvalidOrderError("เหตุผลต้องเป็นข้อความ");
  }

  const trimmed = value.trim();
  if (trimmed.length === 0) return null;
  if (trimmed.length > MAX_NOTE_LENGTH) {
    throw new InvalidOrderError(
      `เหตุผลยาวเกิน ${MAX_NOTE_LENGTH} ตัวอักษร`,
    );
  }

  return trimmed;
}

function parsePaymentStatus(value: unknown): PaymentStatus {
  if (value !== "unpaid" && value !== "paid") {
    throw new InvalidOrderError(
      "สถานะการชำระเงินต้องเป็น unpaid หรือ paid",
    );
  }

  return value;
}

function parsePaymentMethod(
  value: unknown,
  status: PaymentStatus,
): PaymentMethod | null {
  if (status === "unpaid") return null;

  if (value !== "cash" && value !== "transfer") {
    throw new InvalidOrderError(
      "วิธีจ่ายต้องเป็นเงินสด (cash) หรือโอน (transfer)",
    );
  }

  return value;
}

function parsePaymentAmount(value: unknown): number | null {
  if (value === undefined || value === null || value === "") return null;

  if (
    typeof value !== "number" ||
    !Number.isInteger(value) ||
    value < 0 ||
    value > MAX_PAYMENT_AMOUNT
  ) {
    throw new InvalidOrderError(
      `จำนวนเงินที่รับต้องเป็นจำนวนเต็ม 0–${MAX_PAYMENT_AMOUNT} สตางค์`,
    );
  }

  return value;
}

/** POST /api/orders/:id/transition — เดินสถานะหรือยกเลิก */
export async function transitionOrder(
  service: SupabaseClient,
  orderId: string,
  body: unknown,
  actor: OrderActor,
): Promise<SavedOrder> {
  if (typeof body !== "object" || body === null || Array.isArray(body)) {
    throw new InvalidOrderError("body ต้องเป็น object");
  }

  const record = body as Record<string, unknown>;
  const version = parseVersion(record.version);
  const toStatus = parseTransitionStatus(record.status);
  const reason = parseReason(record.reason);

  const { data, error } = await service.rpc("transition_order_status", {
    p_order_id: orderId,
    p_expected_version: version,
    p_to_status: toStatus,
    p_actor_id: actor.id,
    p_actor_role: actor.role,
    p_reason: reason,
  });

  if (error) throw error;

  return unwrap(data);
}

/** POST /api/orders/:id/payment — บันทึกวิธีจ่ายและสถานะการชำระเงิน */
export async function recordOrderPayment(
  service: SupabaseClient,
  orderId: string,
  body: unknown,
  actor: OrderActor,
): Promise<OrderWithPayment> {
  if (typeof body !== "object" || body === null || Array.isArray(body)) {
    throw new InvalidOrderError("body ต้องเป็น object");
  }

  const record = body as Record<string, unknown>;
  const version = parseVersion(record.version);
  const status = parsePaymentStatus(record.status);
  const method = parsePaymentMethod(record.method, status);
  const amountReceived = parsePaymentAmount(record.amountReceived);
  const transferReference =
    status === "paid"
      ? optionalText(
          record.transferReference,
          "เลขอ้างอิงการโอน",
          MAX_TRANSFER_REFERENCE_LENGTH,
        )
      : null;

  const { data, error } = await service.rpc("record_order_payment", {
    p_order_id: orderId,
    p_expected_version: version,
    p_payment_status: status,
    p_payment_method: method,
    p_amount_received: amountReceived,
    p_transfer_reference: transferReference,
    p_actor_id: actor.id,
  });

  if (error) throw error;

  return unwrapPayment(data);
}

/** DELETE /api/orders/:id — ย้ายใบที่ยังไม่เริ่มส่งเข้าถังขยะ (กู้คืนได้) */
export async function deleteOrder(
  service: SupabaseClient,
  orderId: string,
  body: unknown,
): Promise<SavedOrder> {
  if (typeof body !== "object" || body === null || Array.isArray(body)) {
    throw new InvalidOrderError("body ต้องเป็น object");
  }

  const version = parseVersion((body as Record<string, unknown>).version);

  const { data, error } = await service.rpc("move_order_to_trash", {
    p_order_id: orderId,
    p_expected_version: version,
  });

  if (error) throw error;

  return unwrap(data);
}

/** POST /api/orders/:id/restore — นำใบกลับจากถังขยะพร้อมรายการเดิม */
export async function restoreOrder(
  service: SupabaseClient,
  orderId: string,
): Promise<SavedOrder> {
  const { data, error } = await service.rpc("restore_trashed_order", {
    p_order_id: orderId,
  });

  if (error) throw error;

  return unwrap(data);
}

export function isOrderId(value: string): boolean {
  return UUID_PATTERN.test(value);
}
