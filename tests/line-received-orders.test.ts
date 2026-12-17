import { describe, expect, it } from "vitest";

import {
  buildDeliveringOrdersMessage,
  buildReceivedOrdersMessage,
  isReceivedOrdersCommand,
  MAX_ORDER_LIST_BUBBLES,
  type OrderCard,
} from "@/src/line/received-orders";
import type { LineFlexMessage } from "@/src/line/client";
import { formatMoney } from "@/src/orders/format";

type FlexNode = {
  type: string;
  text?: string;
  size?: string;
  maxLines?: number;
  contents?: FlexNode[];
  action?: { type: string; label?: string; uri?: string; data?: string };
};

type FlexBubble = {
  type: string;
  size?: string;
  header?: FlexNode;
  body?: FlexNode;
  footer?: FlexNode;
};

type FlexContents = FlexBubble & {
  contents?: FlexBubble[];
};

function bubbles(message: LineFlexMessage): FlexBubble[] {
  const contents = message.contents as unknown as FlexContents;
  return contents.type === "bubble"
    ? [contents as unknown as FlexBubble]
    : (contents.contents ?? []);
}

function allTexts(node: FlexNode | undefined): string[] {
  if (!node) return [];
  if (node.type === "text") return node.text ? [node.text] : [];
  return (node.contents ?? []).flatMap(allTexts);
}

function texts(bubble: FlexBubble): string[] {
  return [
    ...allTexts(bubble.header),
    ...allTexts(bubble.body),
    ...allTexts(bubble.footer),
  ];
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
    createdAt: "2026-12-12T02:00:00Z",
    unmatched: false,
    itemCount: 1,
    messages: [{ body: "โกโก้ปั่น 2 แก้วครับ" }],
    ...overrides,
  };
}

const BASE_URL = "https://pos.example.test";

function manyOrders(count: number): OrderCard[] {
  return Array.from({ length: count }, (_, index) =>
    order({
      id: `order-${index}`,
      orderNumber: `261212-${String(index + 1).padStart(3, "0")}`,
    }),
  );
}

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
      orders: manyOrders(3),
      appBaseUrl: BASE_URL,
    });

    expect(message.type).toBe("flex");
    expect(message.altText).toContain("3");
    expect(bubbles(message)).toHaveLength(3);
  });

  it("การ์ดแสดงข้อความลูกค้าเต็มแทนรายการเมนู พร้อมจำนวนรายการและยอดรวม", () => {
    const message = buildReceivedOrdersMessage({
      orders: [
        order({
          itemCount: 2,
          messages: [
            { body: "โกโก้ปั่น 2 แก้วครับ" },
            { body: "ชาไทย 1 แก้ว หวานน้อย" },
          ],
          total: 9_000,
        }),
      ],
      appBaseUrl: BASE_URL,
    });

    const [bubble] = bubbles(message);
    const lines = texts(bubble);

    expect(lines).toContain("261212-001");
    expect(lines).toContain("โกโก้ปั่น 2 แก้วครับ\nชาไทย 1 แก้ว หวานน้อย");
    expect(lines).not.toContain("โกโก้ปั่น ×2");
    expect(lines).toContain("2 รายการ");
    expect(lines).toContain(formatMoney(9_000));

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

  it("บับเบิลเป็น mega และข้อความลูกค้าเป็น lg ไม่เกิน 4 บรรทัด", () => {
    const message = buildReceivedOrdersMessage({
      orders: [order()],
      appBaseUrl: BASE_URL,
    });

    const [bubble] = bubbles(message);
    expect(bubble.size).toBe("mega");

    const messageNode = bubble.body?.contents?.find(
      (component) => component.type === "text",
    );

    expect(messageNode).toMatchObject({ size: "lg", maxLines: 4, wrap: true });
  });

  it("ตัดข้อความลูกค้าที่ 150 grapheme เพื่อกันเพดาน payload", () => {
    const long = "ชาไทยหวานน้อย".repeat(40);
    const message = buildReceivedOrdersMessage({
      orders: [order({ messages: [{ body: long }] })],
      appBaseUrl: BASE_URL,
    });

    const [bubble] = bubbles(message);
    const shown = texts(bubble).find((line) => line.startsWith("ชาไทยหวานน้อย"));

    // นับเป็น grapheme เพราะสระ/วรรณยุกต์ไทยกินหลาย code unit ต่อหนึ่งตัวอักษร
    const graphemes = [
      ...new Intl.Segmenter("th", { granularity: "grapheme" }).segment(
        shown ?? "",
      ),
    ].length;

    expect(shown).toBeDefined();
    expect(graphemes).toBeLessThanOrEqual(150);
    expect(shown?.endsWith("…")).toBe(true);
  });

  it("ตัดข้อความโดยไม่ผ่า surrogate pair ของอีโมจิ", () => {
    const message = buildReceivedOrdersMessage({
      orders: [order({ messages: [{ body: "😀".repeat(200) }] })],
      appBaseUrl: BASE_URL,
    });

    const shown = texts(bubbles(message)[0]).find((line) =>
      line.includes("😀"),
    );

    expect(shown).toBe(`${"😀".repeat(149)}…`);
  });

  it("ตัดข้อความโดยไม่แยกสระหรือวรรณยุกต์ไทยออกจากพยัญชนะ", () => {
    const message = buildReceivedOrdersMessage({
      orders: [order({ messages: [{ body: "ก้".repeat(200) }] })],
      appBaseUrl: BASE_URL,
    });

    const shown = texts(bubbles(message)[0]).find((line) =>
      line.startsWith("ก้"),
    );

    expect(shown).toBe(`${"ก้".repeat(149)}…`);
  });

  it("ใบที่ไม่มีข้อความลูกค้าแสดงข้อความแทน", () => {
    const message = buildReceivedOrdersMessage({
      orders: [order({ messages: [] })],
      appBaseUrl: BASE_URL,
    });

    expect(texts(bubbles(message)[0])).toContain("ไม่มีข้อความจากลูกค้า");
  });

  it("ใบที่ยังไม่มีรายการที่จับได้บอกตรง ๆ แทน 0 รายการ", () => {
    const message = buildReceivedOrdersMessage({
      orders: [order({ itemCount: 0, total: 0 })],
      appBaseUrl: BASE_URL,
    });

    const lines = texts(bubbles(message)[0]);

    expect(lines).toContain("ยังไม่มีรายการที่จับได้");
    expect(lines).not.toContain("0 รายการ");
  });

  it("แสดงเวลารับพร้อมวันที่ตามเวลาไทย", () => {
    const message = buildReceivedOrdersMessage({
      orders: [order({ createdAt: "2026-12-12T02:00:00Z" })],
      appBaseUrl: BASE_URL,
    });

    expect(texts(bubbles(message)[0])).toContain("รับ 09:00 น. · 12 ธ.ค. 2569");
  });

  it("วันที่บนการ์ดเป็นวันตามเวลาไทย ไม่ใช่วันตาม UTC", () => {
    // 2026-12-11 18:30 UTC = 2026-12-12 01:30 ตามเวลาไทย
    const message = buildReceivedOrdersMessage({
      orders: [order({ createdAt: "2026-12-11T18:30:00Z" })],
      appBaseUrl: BASE_URL,
    });

    expect(texts(bubbles(message)[0])).toContain("รับ 01:30 น. · 12 ธ.ค. 2569");
  });

  it("แสดงป้ายจับเมนูไม่ได้ตามข้อมูลจริง และไม่แสดงสถานะการชำระเงินบนการ์ด", () => {
    const message = buildReceivedOrdersMessage({
      orders: [
        order({ unmatched: true }),
        order({
          id: "22222222-2222-4222-8222-222222222222",
          orderNumber: "261212-002",
          unmatched: false,
        }),
      ],
      appBaseUrl: BASE_URL,
    });

    const [unmatched, matched] = bubbles(message);

    expect(texts(unmatched)).toContain("จับเมนูไม่ได้");
    expect(texts(unmatched)).not.toContain("ยังไม่ชำระ");
    expect(texts(matched)).not.toContain("จับเมนูไม่ได้");
    expect(texts(matched)).not.toContain("ชำระแล้ว");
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

  it("เกิน 5 ใบเหลือ 4 การ์ดพร้อมบับเบิลสรุปอีก N ใบ รวมแล้วไม่เกิน 5 บับเบิล", () => {
    const message = buildReceivedOrdersMessage({
      orders: manyOrders(30),
      appBaseUrl: BASE_URL,
    });

    const all = bubbles(message);

    expect(MAX_ORDER_LIST_BUBBLES).toBe(5);
    expect(all).toHaveLength(5);
    expect(texts(all[4])).toContain("อีก 26 ใบ");
    expect(actions(all[4])).toEqual([
      {
        type: "uri",
        label: "เปิดกระดาน",
        uri: `${BASE_URL}/?tab=received&openExternalBrowser=1`,
      },
    ]);
  });

  it("5 ใบพอดีแสดงครบทั้งห้าไม่มีบับเบิลสรุป", () => {
    const message = buildReceivedOrdersMessage({
      orders: manyOrders(5),
      appBaseUrl: BASE_URL,
    });

    const all = bubbles(message);

    expect(all).toHaveLength(5);
    expect(texts(all[4])).not.toContain("เปิดกระดานเพื่อดูรายการทั้งหมด");
  });

  it("4 ใบพอดีไม่เพิ่มบับเบิลสรุป", () => {
    const message = buildReceivedOrdersMessage({
      orders: manyOrders(4),
      appBaseUrl: BASE_URL,
    });

    expect(bubbles(message)).toHaveLength(4);
  });

  it("ข้อความไม่เกินขีดจำกัดของ LINE และ altText ไม่เกิน 1,500 ตัวอักษร", () => {
    const longMessage = "เมนูทดสอบชื่อยาวมาก".repeat(30);
    const orders = manyOrders(30).map((card) => ({
      ...card,
      messages: Array.from({ length: 7 }, () => ({ body: longMessage })),
    }));

    const message = buildReceivedOrdersMessage({ orders, appBaseUrl: BASE_URL });

    expect(
      Buffer.byteLength(JSON.stringify(message), "utf8"),
    ).toBeLessThanOrEqual(50 * 1024);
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

  it("เกิน 4 ใบเพิ่มบับเบิลสรุปที่เปิดแท็บ delivering", () => {
    const message = buildDeliveringOrdersMessage({
      orders: manyOrders(13),
      appBaseUrl: BASE_URL,
    });
    const all = bubbles(message);

    expect(all).toHaveLength(5);
    expect(texts(all[4])).toContain("อีก 9 ใบ");
    expect(actions(all[4])).toEqual([
      {
        type: "uri",
        label: "เปิดกระดาน",
        uri: `${BASE_URL}/?tab=delivering&openExternalBrowser=1`,
      },
    ]);
  });

  it("altText บอกจำนวนออเดอร์กำลังส่ง", () => {
    const message = buildDeliveringOrdersMessage({
      orders: manyOrders(2),
      appBaseUrl: BASE_URL,
    });

    expect(message.altText).toContain("กำลังส่ง");
    expect(message.altText).toContain("2");
  });
});
