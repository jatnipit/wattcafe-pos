import type { LineFlexMessage } from "@/src/line/client";
import {
  buildOrderTransitionData,
  type OrderListStatus,
} from "@/src/line/postback";
import {
  formatBangkokDate,
  formatClockTime,
  formatMoney,
} from "@/src/orders/format";

/** คำสั่งดูรายการออเดอร์ ต้องตรงทั้งข้อความหลัง trim เท่านั้น */
export const RECEIVED_ORDERS_COMMAND = "รายการออเดอร์";

/** คำสั่งดูออเดอร์ที่กำลังส่ง ใช้บน LINE for PC ที่ไม่แสดง Rich Menu */
export const DELIVERING_ORDERS_COMMAND = "รายการกำลังส่ง";

/**
 * จำนวนบับเบิลสูงสุดต่อ carousel
 *
 * บับเบิล oversized หนึ่งใบกินเกือบเต็มจอ จึงแสดงได้ไม่เกินห้าใบ: ถ้าออเดอร์
 * มีไม่เกินห้าใบแสดงครบ ถ้ามากกว่านั้นเหลือสี่ใบพร้อมบับเบิลสรุป "อีก N ใบ"
 * แทนการปัดผ่านสิบเอ็ดจอ
 */
export const MAX_ORDER_LIST_BUBBLES = 5;

/** จำนวนการ์ดเมื่อต้องเผื่อที่ให้บับเบิลสรุป (บับเบิลสุดท้ายเป็นของสรุป) */
const MAX_CARDS_WITH_SUMMARY = MAX_ORDER_LIST_BUBBLES - 1;

const MAX_MESSAGE_CHARS = 150;
const MAX_MESSAGE_LINES = 4;
const MAX_ORDER_NUMBER_LENGTH = 40;
const MAX_ALT_TEXT_LENGTH = 1_500;

/** ให้ LINE เปิดลิงก์นอก in-app browser (ค่าเฉพาะของ LINE) */
const EXTERNAL_BROWSER_QUERY = "openExternalBrowser=1";

/** ข้อความดิบที่ลูกค้าส่งเข้ามา ตามลำดับเวลาที่ส่ง */
export type CustomerMessage = {
  body: string;
};

export type OrderCard = {
  id: string;
  orderNumber: string;
  /** ใช้กันการ์ดเก่า: transition ตรวจ version ก่อนเปลี่ยนสถานะ */
  version: number;
  /** ยอดรวมหน่วยสตางค์ */
  total: number;
  /** เวลารับออเดอร์ (ISO) ใช้แสดง "รับ HH:mm น. · D MMM YYYY" */
  createdAt: string;
  unmatched: boolean;
  /** จำนวนรายการที่จับได้จริง (ไม่นับแถว fallback) */
  itemCount: number;
  messages: CustomerMessage[];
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
  maxLines?: number;
  flex?: number;
  align?: string;
};

type FlexBox = {
  type: "box";
  layout: "vertical" | "horizontal";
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

/**
 * ตัดข้อความตาม grapheme ไม่ใช่ code unit
 *
 * `slice` ธรรมดาตัดกลาง surrogate pair (อีโมจิ) และกลางสระ/วรรณยุกต์ไทย
 * ทำให้การ์ดแสดงตัวอักษรแตกครึ่งหน้า `…` — Segmenter กันทั้งสองกรณี
 * ส่วน runtime ที่ไม่มี Intl.Segmenter ถอยไปตัดตาม code point (กันอีโมจิแตก
 * แต่สระ/วรรณยุกต์อาจแยกได้)
 */
const graphemeSegmenter =
  typeof Intl.Segmenter === "function"
    ? new Intl.Segmenter("th", { granularity: "grapheme" })
    : null;

function graphemesOf(value: string): string[] {
  if (!graphemeSegmenter) return Array.from(value);

  return Array.from(
    graphemeSegmenter.segment(value),
    (segment) => segment.segment,
  );
}

function truncate(value: string, max: number): string {
  const trimmed = value.trim();
  const graphemes = graphemesOf(trimmed);

  if (graphemes.length <= max) return trimmed;

  return `${graphemes.slice(0, max - 1).join("")}…`;
}

/**
 * ข้อความลูกค้าหลายข้อความต่อกันเป็นก้อนเดียว
 *
 * `maxLines` ตัดแค่ตอนแสดง ไม่ได้ลดขนาด payload จึงต้องตัดที่ฝั่งเซิร์ฟเวอร์
 * ด้วย ไม่งั้นใบที่มีเจ็ดข้อความยาวจะดัน carousel ให้ชนเพดาน 50 KB
 */
function customerText(order: OrderCard): string {
  if (order.messages.length === 0) return "";

  return truncate(
    order.messages.map((message) => message.body.trim()).join("\n"),
    MAX_MESSAGE_CHARS,
  );
}

function messageBlock(order: OrderCard): FlexText {
  const text = customerText(order);

  if (text.length === 0) {
    return {
      type: "text",
      text: "ไม่มีข้อความจากลูกค้า",
      size: "md",
      color: "#6B7280",
      wrap: true,
    };
  }

  return {
    type: "text",
    text,
    size: "lg",
    wrap: true,
    maxLines: MAX_MESSAGE_LINES,
  };
}

function badges(order: OrderCard): FlexText[] {
  if (!order.unmatched) return [];

  return [
    {
      type: "text",
      text: "จับเมนูไม่ได้",
      size: "xs",
      weight: "bold",
      color: "#B45309",
    },
  ];
}

function receivedAt(order: OrderCard): FlexText {
  return {
    type: "text",
    text: `รับ ${formatClockTime(order.createdAt)} น. · ${formatBangkokDate(order.createdAt)}`,
    size: "xs",
    color: "#6B7280",
  };
}

/** แถวยอดรวม: จำนวนรายการชิดซ้าย ยอดเงินชิดขวา */
function totalRow(order: OrderCard): FlexBox {
  const itemCount =
    order.itemCount === 0
      ? "ยังไม่มีรายการที่จับได้"
      : `${order.itemCount} รายการ`;

  return {
    type: "box",
    layout: "horizontal",
    margin: "md",
    contents: [
      {
        type: "text",
        text: itemCount,
        size: "sm",
        color: "#6B7280",
        flex: 0,
      } satisfies FlexText,
      {
        type: "text",
        text: formatMoney(order.total),
        size: "md",
        weight: "bold",
        align: "end",
      } satisfies FlexText,
    ],
  };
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
    size: "mega",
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
        receivedAt(order),
      ],
    },
    body: {
      type: "box",
      layout: "vertical",
      spacing: "md",
      contents: [messageBlock(order), totalRow(order)],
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
    size: "mega",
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
    size: "mega",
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
  const cards =
    input.orders.length <= MAX_ORDER_LIST_BUBBLES
      ? input.orders
      : input.orders.slice(0, MAX_CARDS_WITH_SUMMARY);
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
 * การ์ดแสดงข้อความลูกค้าต่อกัน (ตัดที่ ~150 ตัวอักษร) แทนรายการเมนู เพราะ Staff
 * อ่านคำสั่งซื้อจริงพร้อมบริบทที่ matcher ไม่เก็บ (ความหวาน น้ำแข็ง หมายเหตุ) —
 * จำนวนรายการกับยอดรวมยังอยู่เพื่อบอกว่าระบบจับได้กี่อย่าง ส่วนสถานะการชำระเงิน
 * ดูบนกระดานเว็บเท่านั้น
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
