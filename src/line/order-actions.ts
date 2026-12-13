import type { LinkedStaff } from "@/src/auth/line-links";
import type { LineMessage } from "@/src/line/client";
import { parseOrderPostback, type OrderListStatus } from "@/src/line/postback";
import {
  buildOrdersMessage,
  type OrderCard,
} from "@/src/line/received-orders";
import { replySafely, type LineReplyFn } from "@/src/line/reply-safe";
import {
  InvalidTransitionError,
  OrderNotFoundError,
  OrderTransitionForbiddenError,
  OrderVersionConflictError,
} from "@/src/orders/service";

export type OrderActionOutcome =
  | "listed"
  | "applied"
  | "stale"
  | "not_found"
  | "forbidden"
  | "failed"
  | "unknown";

export type OrderActionDeps = {
  reply: LineReplyFn;
  loadOrders: (status: OrderListStatus) => Promise<OrderCard[]>;
  /**
   * เรียก transition จริง แล้วปล่อย error ของ order service ออกมา
   *
   * ตัวจัดการจะแปลง version conflict เป็นข้อความ "สถานะเปลี่ยนแล้ว"
   * แทนการตอบ error เงียบ
   */
  transitionOrder: (input: {
    orderId: string;
    version: number;
    status: "delivering" | "delivered";
    actor: { id: string; role: string };
  }) => Promise<void>;
  appBaseUrl: string;
};

export type OrderPostbackInput = {
  data: string | undefined;
  staff: LinkedStaff;
  replyToken?: string;
};

const STALE_TEXT =
  "สถานะหรือข้อมูลออเดอร์นี้เปลี่ยนไปแล้ว — นี่คือลิสต์ล่าสุด";
const UNKNOWN_TEXT = "ไม่รู้จักคำสั่งนี้";
const NOT_FOUND_TEXT = "ไม่พบออเดอร์นี้ อาจถูกลบไปแล้ว";
const FORBIDDEN_TEXT = "เฉพาะ Super Admin เท่านั้นที่ทำได้";
const FAILED_TEXT = "เปลี่ยนสถานะไม่สำเร็จ ลองใหม่อีกครั้ง";

/**
 * จัดการ postback จากปุ่มบนการ์ด/ลิสต์
 *
 * - list: ตอบ Flex ของแท็บนั้น
 * - deliver/delivered: เปลี่ยนสถานะแล้วตอบลิสต์ล่าสุดของแท็บต้นทาง
 *   (deliver มาจาก Received, delivered มาจาก Delivering)
 * - การ์ดเก่า/version ไม่ตรง: บอกว่าสถานะเปลี่ยนแล้วพร้อมลิสต์ใหม่
 *
 * ไม่ throw ออกไป: webhook ต้องตอบ 200 แม้ปุ่มจะใช้ไม่ได้
 */
export async function handleOrderPostback(
  input: OrderPostbackInput,
  deps: OrderActionDeps,
): Promise<OrderActionOutcome> {
  const onError = (label: string, error: unknown) => console.error(label, error);

  const action = parseOrderPostback(input.data);

  if (!action) {
    await replySafely(deps.reply, "line order action reply failed", input.replyToken, [
      { type: "text", text: UNKNOWN_TEXT },
    ]);
    return "unknown";
  }

  async function replyList(
    status: OrderListStatus,
    text?: string,
  ): Promise<void> {
    let messages: LineMessage[];

    try {
      const orders = await deps.loadOrders(status);
      const list = buildOrdersMessage({
        orders,
        appBaseUrl: deps.appBaseUrl,
        status,
      });

      messages = text
        ? [{ type: "text", text }, list]
        : [list];
    } catch (error) {
      onError("line order list load failed", error);
      messages = [
        {
          type: "text",
          text: text ?? "โหลดรายการออเดอร์ไม่สำเร็จ ลองเปิดรายการอีกครั้ง",
        },
      ];
    }

    await replySafely(
      deps.reply,
      "line order action reply failed",
      input.replyToken,
      messages,
    );
  }

  if (action.kind === "list") {
    await replyList(action.status);
    return "listed";
  }

  // หลังเปลี่ยนสถานะ ใบจะออกจากแท็บต้นทาง: deliver มาจาก Received,
  // delivered มาจาก Delivering จึงตอบลิสต์ของแท็บต้นทางเป็น "ลิสต์ใหม่"
  const listAfter: OrderListStatus =
    action.status === "delivering" ? "received" : "delivering";

  try {
    await deps.transitionOrder({
      orderId: action.orderId,
      version: action.version,
      status: action.status,
      actor: { id: input.staff.userId, role: input.staff.role },
    });
  } catch (error) {
    if (
      error instanceof OrderVersionConflictError ||
      error instanceof InvalidTransitionError
    ) {
      await replyList(listAfter, STALE_TEXT);
      return "stale";
    }

    if (error instanceof OrderNotFoundError) {
      await replyList(listAfter, NOT_FOUND_TEXT);
      return "not_found";
    }

    if (error instanceof OrderTransitionForbiddenError) {
      await replySafely(
        deps.reply,
        "line order action reply failed",
        input.replyToken,
        [{ type: "text", text: FORBIDDEN_TEXT }],
      );
      return "forbidden";
    }

    onError("line order action failed", error);
    await replySafely(
      deps.reply,
      "line order action reply failed",
      input.replyToken,
      [{ type: "text", text: FAILED_TEXT }],
    );
    return "failed";
  }

  await replyList(listAfter);
  return "applied";
}
