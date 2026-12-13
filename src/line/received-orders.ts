import type { LineFlexMessage } from "@/src/line/client";
import {
  buildOrderTransitionData,
  type OrderListStatus,
} from "@/src/line/postback";
import { formatMoney, paymentStatusLabels } from "@/src/orders/format";
import type { PaymentStatus } from "@/src/orders/payment";

/** คำสั่งดูรายการออเดอร์ ต้องตรงทั้งข้อความหลัง trim เท่านั้น */
export const RECEIVED_ORDERS_COMMAND = "รายการออเดอร์";

/** คำสั่งดูออเดอร์ที่กำลังส่ง ใช้บน LINE for PC ที่ไม่แสดง Rich Menu */
export const DELIVERING_ORDERS_COMMAND = "รายการกำลังส่ง";

/** แสดงการ์ดออเดอร์ได้สูงสุด 11 ใบ แล้วสรุปที่เหลือในบับเบิลที่ 12 */
export const MAX_RECEIVED_CARDS = 11;

const MAX_MENU_LINES = 3;
const MAX_ITEM_NAME_LENGTH = 40;
const MAX_ORDER_NUMBER_LENGTH = 40;
const MAX_ALT_TEXT_LENGTH = 1_500;

/** ให้ LINE เปิดลิงก์นอก in-app browser (ค่าเฉพาะของ LINE) */
const EXTERNAL_BROWSER_QUERY = "openExternalBrowser=1";

export type ReceivedOrderItem = {
  name: string;
  quantity: number;
};

export type OrderCard = {
  id: string;
  orderNumber: string;
  /** ใช้กันการ์ดเก่า: transition ตรวจ version ก่อนเปลี่ยนสถานะ */
  version: number;
  /** ยอดรวมหน่วยสตางค์ */
  total: number;
  unmatched: boolean;
  paymentStatus: PaymentStatus;
  items: ReceivedOrderItem[];
};

export function isReceivedOrdersCommand(text: string): boolean {
  return text.trim() === RECEIVED_ORDERS_COMMAND;
}

export function isDeliveringOrdersCommand(text: string): boolean {
  return text.trim() === DELIVERING_ORDERS_COMMAND;
}

type FlexText = {
  type: "text";
  text: string;
  size?: string;
  weight?: string;
  color?: string;
  wrap?: boolean;
  margin?: string;
};

type FlexBox = {
  type: "box";
  layout: "vertical";
  spacing?: string;
  margin?: string;
  contents: Record<string, unknown>[];
};

type FlexBubble = {
  type: "bubble";
  size?: string;
  header?: FlexBox;
  body?: FlexBox;
  footer?: FlexBox;
};

function truncate(value: string, max: number): string {
  const trimmed = value.trim();
  if (trimmed.length <= max) return trimmed;
  return `${trimmed.slice(0, max - 1)}…`;
}

function menuLines(items: ReceivedOrderItem[]): string[] {
  if (items.length === 0) return ["ยังไม่มีรายการ"];

  const toLine = (item: ReceivedOrderItem) =>
    `${truncate(item.name, MAX_ITEM_NAME_LENGTH)} ×${item.quantity}`;

  if (items.length <= MAX_MENU_LINES) {
    return items.map(toLine);
  }

  const shown = items.slice(0, MAX_MENU_LINES - 1).map(toLine);
  return [...shown, `และอีก ${items.length - (MAX_MENU_LINES - 1)} รายการ`];
}

function badges(order: OrderCard): FlexText[] {
  const list: FlexText[] = [];

  if (order.unmatched) {
    list.push({
      type: "text",
      text: "จับเมนูไม่ได้",
      size: "xs",
      weight: "bold",
      color: "#B45309",
    });
  }

  if (order.paymentStatus === "unpaid") {
    list.push({
      type: "text",
      text: paymentStatusLabels.unpaid,
      size: "xs",
      weight: "bold",
      color: "#B91C1C",
    });
  }

  return list;
}

/** ปุ่ม postback ของแถวนี้ อ่านกลับด้วย parseOrderPostback ฝั่ง handler */
type FooterContent = Record<string, unknown>;

function boardFooter(baseUrl: string, status: OrderListStatus): FlexBox {
  return {
    type: "box",
    layout: "vertical",
    contents: [
      {
        type: "button",
        style: "secondary",
        height: "sm",
        action: {
          type: "uri",
          label: "เปิดกระดาน",
          uri: `${baseUrl}/?tab=${status}&${EXTERNAL_BROWSER_QUERY}`,
        },
      },
    ],
  };
}

function transitionButton(
  order: OrderCard,
  input: { action: "deliver" | "delivered"; label: string },
): FooterContent {
  return {
    type: "button",
    style: "primary",
    height: "sm",
    action: {
      type: "postback",
      label: input.label,
      data: buildOrderTransitionData({
        action: input.action,
        orderId: order.id,
        version: order.version,
      }),
    },
  };
}

function orderFooter(
  order: OrderCard,
  baseUrl: string,
  status: OrderListStatus,
): FlexBox {
  const contents: FooterContent[] =
    status === "received"
      ? [
          transitionButton(order, { action: "deliver", label: "พร้อมส่ง" }),
          {
            type: "button",
            style: "secondary",
            height: "sm",
            action: {
              type: "uri",
              label: "แก้ไขออเดอร์",
              uri: `${baseUrl}/orders/${order.id}?${EXTERNAL_BROWSER_QUERY}`,
            },
          },
        ]
      : [transitionButton(order, { action: "delivered", label: "ส่งสำเร็จ" })];

  return {
    type: "box",
    layout: "vertical",
    spacing: "sm",
    contents,
  };
}

function orderBubble(
  order: OrderCard,
  baseUrl: string,
  status: OrderListStatus,
): FlexBubble {
  return {
    type: "bubble",
    size: "kilo",
    header: {
      type: "box",
      layout: "vertical",
      spacing: "sm",
      contents: [
        {
          type: "text",
          text: truncate(order.orderNumber, MAX_ORDER_NUMBER_LENGTH),
          size: "md",
          weight: "bold",
          wrap: true,
        },
        ...badges(order),
      ],
    },
    body: {
      type: "box",
      layout: "vertical",
      spacing: "sm",
      contents: [
        ...menuLines(order.items).map(
          (line): FlexText => ({
            type: "text",
            text: line,
            size: "sm",
            wrap: true,
          }),
        ),
        {
          type: "text",
          text: `รวม ${formatMoney(order.total)}`,
          size: "md",
          weight: "bold",
          margin: "md",
        },
      ],
    },
    footer: orderFooter(order, baseUrl, status),
  };
}

function emptyBubble(baseUrl: string, status: OrderListStatus): FlexBubble {
  const title =
    status === "received" ? "ยังไม่มีออเดอร์ที่ต้องทำ" : "ไม่มีออเดอร์ที่กำลังส่ง";
  const hint =
    status === "received"
      ? "ออเดอร์ใหม่จะขึ้นที่นี่เมื่อมีข้อความสั่งซื้อเข้ามา"
      : "กดพร้อมส่งบนการ์ดออเดอร์ใหม่ แล้วใบจะมาอยู่ที่นี่";

  return {
    type: "bubble",
    body: {
      type: "box",
      layout: "vertical",
      spacing: "md",
      contents: [
        {
          type: "text",
          text: title,
          size: "md",
          weight: "bold",
          wrap: true,
        },
        {
          type: "text",
          text: hint,
          size: "sm",
          color: "#6B7280",
          wrap: true,
        },
      ],
    },
    footer: boardFooter(baseUrl, status),
  };
}

function moreBubble(
  remaining: number,
  baseUrl: string,
  status: OrderListStatus,
): FlexBubble {
  return {
    type: "bubble",
    body: {
      type: "box",
      layout: "vertical",
      spacing: "md",
      contents: [
        {
          type: "text",
          text: `อีก ${remaining} ใบ`,
          size: "lg",
          weight: "bold",
          wrap: true,
        },
        {
          type: "text",
          text: "เปิดกระดานเพื่อดูรายการทั้งหมด",
          size: "sm",
          color: "#6B7280",
          wrap: true,
        },
      ],
    },
    footer: boardFooter(baseUrl, status),
  };
}

function altText(count: number, status: OrderListStatus): string {
  const text =
    count === 0
      ? status === "received"
        ? "ยังไม่มีออเดอร์ที่ต้องทำ"
        : "ไม่มีออเดอร์ที่กำลังส่ง"
      : status === "received"
        ? `รายการออเดอร์ ${count} ใบ`
        : `ออเดอร์กำลังส่ง ${count} ใบ`;

  return text.slice(0, MAX_ALT_TEXT_LENGTH);
}

export function buildOrdersMessage(input: {
  orders: OrderCard[];
  appBaseUrl: string;
  status: OrderListStatus;
}): LineFlexMessage {
  const baseUrl = input.appBaseUrl.replace(/\/+$/, "");
  const cards = input.orders.slice(0, MAX_RECEIVED_CARDS);
  const remaining = input.orders.length - cards.length;

  const bubbles: FlexBubble[] =
    input.orders.length === 0
      ? [emptyBubble(baseUrl, input.status)]
      : [
          ...cards.map((order) => orderBubble(order, baseUrl, input.status)),
          ...(remaining > 0
            ? [moreBubble(remaining, baseUrl, input.status)]
            : []),
        ];

  return {
    type: "flex",
    altText: altText(input.orders.length, input.status),
    contents:
      bubbles.length === 1
        ? bubbles[0]
        : { type: "carousel", contents: bubbles },
  };
}

/**
 * สร้าง Flex message ของออเดอร์ Received เรียงตามลำดับที่ผู้เรียกส่งมา
 *
 * ไม่มีชื่อลูกค้าในบับเบิล การ์ดจึงเหลือเลขที่ ป้าย เมนู ยอดรวม ปุ่มพร้อมส่ง
 * และปุ่มแก้ไข บับเบิลเดียวใช้ `bubble` ตรง ๆ เพราะ carousel ของ LINE ต้องมี
 * อย่างน้อย 2 บับเบิล
 */
export function buildReceivedOrdersMessage(input: {
  orders: OrderCard[];
  appBaseUrl: string;
}): LineFlexMessage {
  return buildOrdersMessage({ ...input, status: "received" });
}

/** สร้าง Flex message ของออเดอร์ Delivering พร้อมปุ่มส่งสำเร็จ */
export function buildDeliveringOrdersMessage(input: {
  orders: OrderCard[];
  appBaseUrl: string;
}): LineFlexMessage {
  return buildOrdersMessage({ ...input, status: "delivering" });
}
