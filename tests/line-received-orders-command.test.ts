import { createClient } from "@supabase/supabase-js";
import { afterAll, beforeEach, describe, expect, it } from "vitest";

import { findLinkedStaff, redeemLineLinkCode } from "@/src/auth/line-links";
import { createSupabaseMessageStore } from "@/src/db/supabase-store";
import type { LineFlexMessage, LineMessage } from "@/src/line/client";
import { hashLinkCode } from "@/src/line/link";
import { loadMatchDictionary } from "@/src/matching/dictionary";
import {
  listDeliveringOrdersForLine,
  listReceivedOrdersForLine,
} from "@/src/orders/received-orders";

import { uniqueEmail } from "./support/auth";
import { createTestSql, resetData } from "./support/db";
import {
  textMessageEvent,
  webhookPayload,
  webhookRequest,
} from "./support/fixtures";
import { createTestWebhook } from "./support/webhook";

const CHANNEL_SECRET = "test-channel-secret";
const PEPPER = "test-link-code-pepper";
const BASE_URL = "https://pos.example.test";
const SENDER = "Ulist0000000000000000000000001";

const sql = createTestSql();
const client = createClient(
  process.env.SUPABASE_URL as string,
  process.env.SUPABASE_SERVICE_ROLE_KEY as string,
  { auth: { persistSession: false, autoRefreshToken: false } },
);

async function seedLinkedStaff(): Promise<void> {
  const { error } = await client.from("users").insert({
    email: uniqueEmail("list-staff"),
    display_name: "Staff ดูรายการ",
    role: "staff",
    status: "active",
    line_user_id: SENDER,
    line_linked_at: new Date().toISOString(),
  });

  if (error) throw error;
}

type SeedOrderInput = {
  orderNumber: string;
  status?: string;
  createdAt: string;
  deleted?: boolean;
  unmatched?: boolean;
  paid?: boolean;
  items?: { name: string; quantity: number; unitPrice: number }[];
};

async function seedOrder({
  orderNumber,
  status = "received",
  createdAt,
  deleted = false,
  unmatched = false,
  paid = false,
  items = [{ name: "โกโก้ปั่น", quantity: 2, unitPrice: 4_500 }],
}: SeedOrderInput): Promise<string> {
  const [order] = await sql<{ id: string }[]>`
    insert into public.orders (
      order_number, status, source, intake_unmatched, intake_finalized_at,
      created_at, last_message_at, deleted_at
    )
    values (
      ${orderNumber}, ${status}, 'manual', ${unmatched}, ${createdAt},
      ${createdAt}, ${createdAt}, ${deleted ? createdAt : null}
    )
    returning id
  `;

  for (const item of items) {
    await sql`
      insert into public.order_items (order_id, name, quantity, unit_price)
      values (${order.id}, ${item.name}, ${item.quantity}, ${item.unitPrice})
    `;
  }

  if (paid) {
    await sql`
      insert into public.payment (order_id, status, method, paid_at)
      values (${order.id}, 'paid', 'cash', ${createdAt})
    `;
  }

  return order.id;
}

function webhook(
  reply: (input: {
    replyToken: string;
    messages: LineMessage[];
  }) => Promise<void>,
) {
  return createTestWebhook({
    channelSecret: CHANNEL_SECRET,
    store: createSupabaseMessageStore(client),
    loadDictionary: () => loadMatchDictionary(client),
    findLinkedStaff: (lineUserId) => findLinkedStaff(client, lineUserId),
    hashLinkCode: (code) => hashLinkCode(PEPPER, code),
    redeemLinkCode: (input) => redeemLineLinkCode(client, input),
    reply,
    loadOrders: (status) =>
      status === "received"
        ? listReceivedOrdersForLine(client)
        : listDeliveringOrdersForLine(client),
    appBaseUrl: BASE_URL,
  });
}

function replyRecorder() {
  const replies: { replyToken: string; messages: LineMessage[] }[] = [];

  return {
    replies,
    reply: async (input: {
      replyToken: string;
      messages: LineMessage[];
    }) => {
      replies.push(input);
    },
  };
}

let eventCounter = 0;

async function send(
  text: string,
  reply: (input: {
    replyToken: string;
    messages: LineMessage[];
  }) => Promise<void>,
  userId = SENDER,
) {
  eventCounter += 1;

  return webhook(reply)(
    webhookRequest({
      channelSecret: CHANNEL_SECRET,
      payload: webhookPayload([
        textMessageEvent({
          webhookEventId: `01HLISTTEST${String(eventCounter).padStart(9, "0")}`,
          userId,
          text,
          replyToken: `rt-list-${eventCounter}`,
          timestamp: 1_790_000_000_000 + eventCounter * 1_000,
        }),
      ]),
    }),
  );
}

type FlexBubbleShape = {
  header?: { contents: { text?: string }[] };
  body?: { contents: { text?: string }[] };
};

type FlexContents = {
  type: string;
  contents?: FlexBubbleShape[];
  header?: { contents: { text?: string }[] };
  body?: { contents: { text?: string }[] };
};

function flexMessage(messages: LineMessage[]): LineFlexMessage {
  const [message] = messages;
  expect(message.type).toBe("flex");
  return message as LineFlexMessage;
}

function bubbleTexts(message: LineFlexMessage): string[] {
  const contents = message.contents as unknown as FlexContents;
  const bubbles =
    contents.type === "bubble" ? [contents] : (contents.contents ?? []);

  return bubbles.flatMap((bubble) =>
    [...(bubble.header?.contents ?? []), ...(bubble.body?.contents ?? [])]
      .flatMap((component) => (component.text ? [component.text] : [])),
  );
}

beforeEach(async () => {
  await resetData(sql);
});

afterAll(async () => {
  await sql.end({ timeout: 5 });
});

describe("คำสั่ง รายการออเดอร์", () => {
  it("ตอบ Flex ของเฉพาะออเดอร์ Received เรียงเก่าสุดก่อน และไม่สร้างออเดอร์ใหม่", async () => {
    await seedLinkedStaff();
    await seedOrder({
      orderNumber: "261212-001",
      createdAt: "2026-12-12T02:00:00Z",
      unmatched: true,
    });
    await seedOrder({
      orderNumber: "261212-002",
      createdAt: "2026-12-12T03:00:00Z",
      paid: true,
    });
    await seedOrder({
      orderNumber: "261212-003",
      status: "delivering",
      createdAt: "2026-12-12T01:00:00Z",
    });
    await seedOrder({
      orderNumber: "261212-004",
      createdAt: "2026-12-11T01:00:00Z",
      deleted: true,
    });

    const { replies, reply } = replyRecorder();
    const response = await send("  รายการออเดอร์  ", reply);

    expect(await response.json()).toMatchObject({
      listed: 1,
      recorded: 0,
      ignored: 0,
    });

    expect(replies).toHaveLength(1);
    const message = flexMessage(replies[0].messages);
    const text = bubbleTexts(message);

    expect(text).toContain("261212-001");
    expect(text).toContain("261212-002");
    expect(text).not.toContain("261212-003");
    expect(text).not.toContain("261212-004");
    expect(text.indexOf("261212-001")).toBeLessThan(
      text.indexOf("261212-002"),
    );

    expect(text).toContain("จับเมนูไม่ได้");

    const [counts] = await sql<{ orders: number; messages: number }[]>`
      select
        (select count(*)::int from public.orders) as orders,
        (select count(*)::int from public.messages) as messages
    `;
    expect(counts).toEqual({ orders: 4, messages: 0 });
  });

  it("ไม่มีออเดอร์แล้วได้บับเบิลว่างพร้อมปุ่มเปิดกระดาน", async () => {
    await seedLinkedStaff();
    const { replies, reply } = replyRecorder();

    await send("รายการออเดอร์", reply);

    const message = flexMessage(replies[0].messages);
    const text = bubbleTexts(message);

    expect(text).toContain("ยังไม่มีออเดอร์ที่ต้องทำ");
    expect(JSON.stringify(message)).toContain(
      `${BASE_URL}/?tab=received&openExternalBrowser=1`,
    );
  });

  it("เกิน 4 ใบได้ 5 บับเบิลและสรุปจำนวนที่เหลือ", async () => {
    await seedLinkedStaff();

    for (let index = 1; index <= 13; index += 1) {
      await seedOrder({
        orderNumber: `261212-${String(index).padStart(3, "0")}`,
        createdAt: `2026-12-12T0${String(index % 10)}:00:00Z`,
      });
    }

    const { replies, reply } = replyRecorder();
    await send("รายการออเดอร์", reply);

    const message = flexMessage(replies[0].messages);
    const contents = message.contents as unknown as FlexContents;

    expect(contents.contents ?? []).toHaveLength(5);
    expect(bubbleTexts(message)).toContain("อีก 9 ใบ");
  });

  it("การ์ดแสดงข้อความลูกค้าเต็มที่ส่งเข้ามาจริง", async () => {
    await seedLinkedStaff();
    await send("ชาไทย 1 แก้ว หวานน้อย", replyRecorder().reply);

    const { replies, reply } = replyRecorder();
    await send("รายการออเดอร์", reply);

    const message = flexMessage(replies[0].messages);
    expect(bubbleTexts(message)).toContain("ชาไทย 1 แก้ว หวานน้อย");
  });

  it("ข้อความที่มีคำสั่งปนอยู่ถูกสร้างเป็นออเดอร์ตามปกติ", async () => {
    await seedLinkedStaff();
    const { replies, reply } = replyRecorder();

    const response = await send("ขอดูรายการออเดอร์หน่อย", reply);

    expect(await response.json()).toMatchObject({ recorded: 1, listed: 0 });
    expect(replies).toHaveLength(0);

    const [count] = await sql<{ orders: number }[]>`
      select count(*)::int as orders from public.orders
    `;
    expect(count.orders).toBe(1);
  });

  it("ผู้ส่งที่ยังไม่ผูกพิมพ์คำสั่งแล้วถูกเพิกเฉย", async () => {
    const { replies, reply } = replyRecorder();

    const response = await send(
      "รายการออเดอร์",
      reply,
      "Ustranger00000000000000000001",
    );

    expect(await response.json()).toMatchObject({
      ignored: 1,
      listed: 0,
      recorded: 0,
    });
    expect(replies).toHaveLength(0);
  });
});
