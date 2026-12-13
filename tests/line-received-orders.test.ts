import { describe, expect, it } from "vitest";

import {
  buildDeliveringOrdersMessage,
  buildReceivedOrdersMessage,
  isReceivedOrdersCommand,
  type OrderCard,
} from "@/src/line/received-orders";
import type { LineFlexMessage } from "@/src/line/client";
import { formatMoney } from "@/src/orders/format";

type FlexText = {
  type: string;
  text?: string;
  color?: string;
};

type FlexButton = {
  type: string;
  action?: { type: string; label?: string; uri?: string; data?: string };
};

type FlexBubble = {
  header?: { contents: FlexText[] };
  body?: { contents: FlexText[] };
  footer?: { contents: FlexButton[] };
};

type FlexContents = {
  type: string;
  contents?: FlexBubble[];
  header?: { contents: FlexText[] };
  body?: { contents: FlexText[] };
  footer?: { contents: FlexButton[] };
};

function bubbles(message: LineFlexMessage): FlexBubble[] {
  const contents = message.contents as unknown as FlexContents;
  return contents.type === "bubble"
    ? [contents as unknown as FlexBubble]
    : (contents.contents ?? []);
}

function texts(bubble: FlexBubble): string[] {
  return [
    ...(bubble.header?.contents ?? []),
    ...(bubble.body?.contents ?? []),
  ].flatMap((component) =>
    component.type === "text" && component.text ? [component.text] : [],
  );
}

function actions(bubble: FlexBubble) {
  return (bubble.footer?.contents ?? []).flatMap((component) =>
    component.action ? [component.action] : [],
  );
}

function order(overrides: Partial<OrderCard> = {}): OrderCard {
  return {
    id: "11111111-1111-4111-8111-111111111111",
    orderNumber: "261212-001",
    version: 1,
    total: 9_000,
    unmatched: false,
    paymentStatus: "unpaid",
    items: [{ name: "โกโก้ปั่น", quantity: 2 }],
    ...overrides,
  };
}

const BASE_URL = "https://pos.example.test";

describe("isReceivedOrdersCommand", () => {
  it("รับเฉพาะข้อความทั้งดุ้นที่เท่ากับ รายการออเดอร์ หลัง trim", () => {
    expect(isReceivedOrdersCommand("รายการออเดอร์")).toBe(true);
    expect(isReceivedOrdersCommand("  รายการออเดอร์  ")).toBe(true);
    expect(isReceivedOrdersCommand("\nรายการออเดอร์\t")).toBe(true);
  });

  it("ไม่ตีความข้อความที่มีคำสั่งปนอยู่", () => {
    expect(isReceivedOrdersCommand("ขอดูรายการออเดอร์หน่อย")).toBe(false);
    expect(isReceivedOrdersCommand("รายการออเดอร์ 2")).toBe(false);
    expect(isReceivedOrdersCommand("รายการออเดอร์\nโกโก้ปั่น")).toBe(false);
    expect(isReceivedOrdersCommand("")).toBe(false);
  });
});

describe("buildReceivedOrdersMessage", () => {
  it("สร้าง Flex carousel ที่มีจำนวนบับเบิลเท่าจำนวนออเดอร์", () => {
    const message = buildReceivedOrdersMessage({
      orders: [
        order(),
        order({ id: "22222222-2222-4222-8222-222222222222", orderNumber: "261212-002" }),
        order({ id: "33333333-3333-4333-8333-333333333333", orderNumber: "261212-003" }),
      ],
      appBaseUrl: BASE_URL,
    });

    expect(message.type).toBe("flex");
    expect(message.altText).toContain("3");
    expect(bubbles(message)).toHaveLength(3);
  });

  it("การ์ดแสดงเลขที่ เมนูไม่เกิน 3 บรรทัด ยอดรวม และปุ่มแก้ไขนอก LINE", () => {
    const message = buildReceivedOrdersMessage({
      orders: [
        order({
          items: [
            { name: "โกโก้ปั่น", quantity: 2 },
            { name: "ชาไทย", quantity: 1 },
            { name: "ชาเขียว", quantity: 1 },
            { name: "ลาเต้", quantity: 1 },
            { name: "อเมริกาโน่", quantity: 1 },
          ],
          total: 9_000,
        }),
      ],
      appBaseUrl: BASE_URL,
    });

    const [bubble] = bubbles(message);
    const lines = texts(bubble);

    expect(lines).toContain("261212-001");
    expect(lines).toContain("โกโก้ปั่น ×2");
    expect(lines).toContain("ชาไทย ×1");
    expect(lines).toContain("และอีก 3 รายการ");
    expect(lines).not.toContain("ชาเขียว ×1");
    expect(lines).toContain(`รวม ${formatMoney(9_000)}`);

    expect(actions(bubble)).toEqual([
      {
        type: "postback",
        label: "พร้อมส่ง",
        data: "action=deliver&orderId=11111111-1111-4111-8111-111111111111&version=1",
      },
      {
        type: "uri",
        label: "แก้ไขออเดอร์",
        uri: `${BASE_URL}/orders/11111111-1111-4111-8111-111111111111?openExternalBrowser=1`,
      },
    ]);
  });

  it("แสดงป้ายจับเมนูไม่ได้และยังไม่ชำระตามข้อมูลจริง", () => {
    const message = buildReceivedOrdersMessage({
      orders: [
        order({ unmatched: true, paymentStatus: "unpaid" }),
        order({
          id: "22222222-2222-4222-8222-222222222222",
          orderNumber: "261212-002",
          unmatched: false,
          paymentStatus: "paid",
        }),
      ],
      appBaseUrl: BASE_URL,
    });

    const [unmatched, paid] = bubbles(message);

    expect(texts(unmatched)).toContain("จับเมนูไม่ได้");
    expect(texts(unmatched)).toContain("ยังไม่ชำระ");

    expect(texts(paid)).not.toContain("จับเมนูไม่ได้");
    expect(texts(paid)).not.toContain("ยังไม่ชำระ");
  });

  it("ไม่มีออเดอร์ได้บับเบิลว่างพร้อมปุ่มเปิดกระดาน", () => {
    const message = buildReceivedOrdersMessage({
      orders: [],
      appBaseUrl: BASE_URL,
    });

    const all = bubbles(message);
    expect(all).toHaveLength(1);
    expect(texts(all[0])).toContain("ยังไม่มีออเดอร์ที่ต้องทำ");
    expect(actions(all[0])).toEqual([
      {
        type: "uri",
        label: "เปิดกระดาน",
        uri: `${BASE_URL}/?tab=received&openExternalBrowser=1`,
      },
    ]);
  });

  it("เกิน 11 ใบเพิ่มบับเบิลสรุปอีก N ใบและไม่เกิน 12 บับเบิล", () => {
    const orders = Array.from({ length: 30 }, (_, index) =>
      order({
        id: `order-${index}`,
        orderNumber: `261212-${String(index + 1).padStart(3, "0")}`,
      }),
    );

    const message = buildReceivedOrdersMessage({ orders, appBaseUrl: BASE_URL });
    const all = bubbles(message);

    expect(all).toHaveLength(12);
    expect(texts(all[11])).toContain("อีก 19 ใบ");
    expect(actions(all[11])).toEqual([
      {
        type: "uri",
        label: "เปิดกระดาน",
        uri: `${BASE_URL}/?tab=received&openExternalBrowser=1`,
      },
    ]);
  });

  it("11 ใบพอดีไม่เพิ่มบับเบิลสรุป", () => {
    const orders = Array.from({ length: 11 }, (_, index) =>
      order({
        id: `order-${index}`,
        orderNumber: `261212-${String(index + 1).padStart(3, "0")}`,
      }),
    );

    const message = buildReceivedOrdersMessage({ orders, appBaseUrl: BASE_URL });

    expect(bubbles(message)).toHaveLength(11);
  });

  it("ข้อความไม่เกินขีดจำกัดของ LINE และ altText ไม่เกิน 1,500 ตัวอักษร", () => {
    const longName = "เมนูทดสอบชื่อยาวมาก".repeat(10);
    const orders = Array.from({ length: 30 }, (_, index) =>
      order({
        id: `order-${index}`,
        orderNumber: `261212-${String(index + 1).padStart(3, "0")}`,
        items: Array.from({ length: 6 }, () => ({
          name: longName,
          quantity: 9,
        })),
      }),
    );

    const message = buildReceivedOrdersMessage({ orders, appBaseUrl: BASE_URL });

    expect(Buffer.byteLength(JSON.stringify(message), "utf8")).toBeLessThanOrEqual(
      50 * 1024,
    );
    expect(message.altText.length).toBeLessThanOrEqual(1_500);
  });

  it("ตัด slash ท้าย base URL เพื่อไม่ให้ลิงก์มี //", () => {
    const message = buildReceivedOrdersMessage({
      orders: [order()],
      appBaseUrl: `${BASE_URL}/`,
    });

    expect(actions(bubbles(message)[0])[1].uri).toBe(
      `${BASE_URL}/orders/11111111-1111-4111-8111-111111111111?openExternalBrowser=1`,
    );
  });
});

describe("buildDeliveringOrdersMessage", () => {
  it("การ์ดกำลังส่งมีปุ่มส่งสำเร็จพร้อม orderId และ version", () => {
    const message = buildDeliveringOrdersMessage({
      orders: [order({ version: 4 })],
      appBaseUrl: BASE_URL,
    });

    const [bubble] = bubbles(message);
    expect(texts(bubble)).toContain("261212-001");

    expect(actions(bubble)).toEqual([
      {
        type: "postback",
        label: "ส่งสำเร็จ",
        data: "action=delivered&orderId=11111111-1111-4111-8111-111111111111&version=4",
      },
    ]);
  });

  it("ไม่มีออเดอร์กำลังส่งได้บับเบิลว่างพร้อมเปิดแท็บ delivering", () => {
    const message = buildDeliveringOrdersMessage({
      orders: [],
      appBaseUrl: BASE_URL,
    });

    const all = bubbles(message);
    expect(all).toHaveLength(1);
    expect(texts(all[0])).toContain("ไม่มีออเดอร์ที่กำลังส่ง");
    expect(actions(all[0])).toEqual([
      {
        type: "uri",
        label: "เปิดกระดาน",
        uri: `${BASE_URL}/?tab=delivering&openExternalBrowser=1`,
      },
    ]);
  });

  it("เกิน 11 ใบเพิ่มบับเบิลสรุปที่เปิดแท็บ delivering", () => {
    const orders = Array.from({ length: 13 }, (_, index) =>
      order({
        id: `order-${index}`,
        orderNumber: `261212-${String(index + 1).padStart(3, "0")}`,
      }),
    );

    const message = buildDeliveringOrdersMessage({
      orders,
      appBaseUrl: BASE_URL,
    });
    const all = bubbles(message);

    expect(all).toHaveLength(12);
    expect(texts(all[11])).toContain("อีก 2 ใบ");
    expect(actions(all[11])).toEqual([
      {
        type: "uri",
        label: "เปิดกระดาน",
        uri: `${BASE_URL}/?tab=delivering&openExternalBrowser=1`,
      },
    ]);
  });

  it("altText บอกจำนวนออเดอร์กำลังส่ง", () => {
    const message = buildDeliveringOrdersMessage({
      orders: [order(), order({ id: "22222222-2222-4222-8222-222222222222" })],
      appBaseUrl: BASE_URL,
    });

    expect(message.altText).toContain("กำลังส่ง");
    expect(message.altText).toContain("2");
  });
});
