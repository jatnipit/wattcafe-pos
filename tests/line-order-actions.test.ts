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
import { transitionOrder } from "@/src/orders/service";

import { uniqueEmail } from "./support/auth";
import { createTestSql, resetData } from "./support/db";
import {
  postbackEvent,
  textMessageEvent,
  webhookPayload,
  webhookRequest,
} from "./support/fixtures";
import { createTestWebhook } from "./support/webhook";

const CHANNEL_SECRET = "test-channel-secret";
const PEPPER = "test-link-code-pepper";
const BASE_URL = "https://pos.example.test";
const SENDER = "Uaction00000000000000000000001";

const sql = createTestSql();
const client = createClient(
  process.env.SUPABASE_URL as string,
  process.env.SUPABASE_SERVICE_ROLE_KEY as string,
  { auth: { persistSession: false, autoRefreshToken: false } },
);

let staffId = "";

async function seedLinkedStaff(role = "staff"): Promise<void> {
  const { data, error } = await client
    .from("users")
    .insert({
      email: uniqueEmail("action-staff"),
      display_name: "Staff กดปุ่ม",
      role,
      status: "active",
      line_user_id: SENDER,
      line_linked_at: new Date().toISOString(),
    })
    .select("id")
    .single();

  if (error) throw error;
  staffId = data.id as string;
}

type SeedOrderInput = {
  orderNumber: string;
  status?: string;
  version?: number;
  createdAt: string;
  deleted?: boolean;
};

async function seedOrder({
  orderNumber,
  status = "received",
  version = 1,
  createdAt,
  deleted = false,
}: SeedOrderInput): Promise<string> {
  const [order] = await sql<{ id: string }[]>`
    insert into public.orders (
      order_number, status, version, source, intake_unmatched,
      intake_finalized_at, created_at, last_message_at, deleted_at
    )
    values (
      ${orderNumber}, ${status}, ${version}, 'manual', false,
      ${createdAt}, ${createdAt}, ${createdAt}, ${deleted ? createdAt : null}
    )
    returning id
  `;

  await sql`
    insert into public.order_items (order_id, name, quantity, unit_price)
    values (${order.id}, 'โกโก้ปั่น', 2, 4500)
  `;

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
    transitionOrder: async (input) => {
      await transitionOrder(
        client,
        input.orderId,
        { version: input.version, status: input.status },
        input.actor,
      );
    },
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

async function sendPostback(
  data: string,
  reply: (input: {
    replyToken: string;
    messages: LineMessage[];
  }) => Promise<void>,
  overrides: { userId?: string; sourceType?: string } = {},
) {
  eventCounter += 1;

  return webhook(reply)(
    webhookRequest({
      channelSecret: CHANNEL_SECRET,
      payload: webhookPayload([
        postbackEvent({
          webhookEventId: `01HACTIONTEST${String(eventCounter).padStart(9, "0")}`,
          userId: overrides.userId ?? SENDER,
          sourceType: overrides.sourceType,
          data,
          replyToken: `rt-action-${eventCounter}`,
        }),
      ]),
    }),
  );
}

async function sendText(text: string, reply: (input: {
  replyToken: string;
  messages: LineMessage[];
}) => Promise<void>) {
  eventCounter += 1;

  return webhook(reply)(
    webhookRequest({
      channelSecret: CHANNEL_SECRET,
      payload: webhookPayload([
        textMessageEvent({
          webhookEventId: `01HACTIONTEST${String(eventCounter).padStart(9, "0")}`,
          userId: SENDER,
          text,
          replyToken: `rt-action-${eventCounter}`,
          timestamp: 1_790_000_000_000 + eventCounter * 1_000,
        }),
      ]),
    }),
  );
}

type OrderRow = {
  id: string;
  status: string;
  version: number;
  delivered_at: Date | null;
};

async function orderRow(orderId: string): Promise<OrderRow> {
  const [row] = await sql<OrderRow[]>`
    select id, status, version, delivered_at
    from public.orders
    where id = ${orderId}
  `;
  return row;
}

async function historyRows() {
  return sql<
    Array<{
      from_status: string;
      to_status: string;
      changed_by: string | null;
      reason: string | null;
    }>
  >`
    select from_status, to_status, changed_by, reason
    from public.order_status_history
    order by changed_at
  `;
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
  const flex = messages.find((message) => message.type === "flex");
  expect(flex).toBeTruthy();
  return flex as LineFlexMessage;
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

function textMessages(messages: LineMessage[]): string[] {
  return messages.flatMap((message) =>
    message.type === "text" ? [message.text] : [],
  );
}

beforeEach(async () => {
  await resetData(sql);
});

afterAll(async () => {
  await sql.end({ timeout: 5 });
});

describe("ปุ่มพร้อมส่ง/ส่งสำเร็จบนการ์ด", () => {
  it("กดพร้อมส่งแล้วเป็น Delivering พร้อม history และลิสต์ Received ไม่มีใบนั้น", async () => {
    await seedLinkedStaff();
    const orderId = await seedOrder({
      orderNumber: "261213-001",
      createdAt: "2026-12-13T02:00:00Z",
    });

    const { replies, reply } = replyRecorder();
    const response = await sendPostback(
      `action=deliver&orderId=${orderId}&version=1`,
      reply,
    );

    expect(await response.json()).toMatchObject({
      postback: 1,
      actioned: 1,
      stale: 0,
    });

    const order = await orderRow(orderId);
    expect(order.status).toBe("delivering");
    expect(order.version).toBe(2);

    expect(await historyRows()).toEqual([
      {
        from_status: "received",
        to_status: "delivering",
        changed_by: staffId,
        reason: null,
      },
    ]);

    expect(replies).toHaveLength(1);
    expect(replies[0].messages).toHaveLength(1);
    expect(replies[0].messages[0].type).toBe("flex");
    expect(bubbleTexts(flexMessage(replies[0].messages))).toContain(
      "ยังไม่มีออเดอร์ที่ต้องทำ",
    );
  });

  it("กดส่งสำเร็จแล้วเป็น Delivered พร้อม history และลิสต์กำลังส่งว่าง", async () => {
    await seedLinkedStaff();
    const orderId = await seedOrder({
      orderNumber: "261213-002",
      status: "delivering",
      version: 3,
      createdAt: "2026-12-13T02:00:00Z",
    });

    const { replies, reply } = replyRecorder();
    const response = await sendPostback(
      `action=delivered&orderId=${orderId}&version=3`,
      reply,
    );

    expect(await response.json()).toMatchObject({ actioned: 1, stale: 0 });

    const order = await orderRow(orderId);
    expect(order.status).toBe("delivered");
    expect(order.version).toBe(4);
    expect(order.delivered_at).not.toBeNull();

    expect(await historyRows()).toEqual([
      {
        from_status: "delivering",
        to_status: "delivered",
        changed_by: staffId,
        reason: null,
      },
    ]);

    expect(replies).toHaveLength(1);
    expect(bubbleTexts(flexMessage(replies[0].messages))).toContain(
      "ไม่มีออเดอร์ที่กำลังส่ง",
    );
  });

  it("กดการ์ดเดิมซ้ำได้ข้อความสถานะเปลี่ยนแล้วพร้อมลิสต์ใหม่", async () => {
    await seedLinkedStaff();
    const orderId = await seedOrder({
      orderNumber: "261213-003",
      createdAt: "2026-12-13T02:00:00Z",
    });

    const first = replyRecorder();
    await sendPostback(
      `action=deliver&orderId=${orderId}&version=1`,
      first.reply,
    );

    const second = replyRecorder();
    const response = await sendPostback(
      `action=deliver&orderId=${orderId}&version=1`,
      second.reply,
    );

    expect(await response.json()).toMatchObject({
      actioned: 0,
      stale: 1,
      postback: 1,
    });

    const order = await orderRow(orderId);
    expect(order.status).toBe("delivering");
    expect(order.version).toBe(2);
    expect(await historyRows()).toHaveLength(1);

    expect(second.replies).toHaveLength(1);
    expect(textMessages(second.replies[0].messages)[0]).toContain(
      "เปลี่ยนไปแล้ว",
    );
    expect(bubbleTexts(flexMessage(second.replies[0].messages))).toContain(
      "ยังไม่มีออเดอร์ที่ต้องทำ",
    );
  });

  it("สอง postback ของการ์ดใบเดียวในชุดเดียวกันเปลี่ยนสถานะครั้งเดียวและแจ้ง stale", async () => {
    await seedLinkedStaff();
    const orderId = await seedOrder({
      orderNumber: "261213-008",
      createdAt: "2026-12-13T02:00:00Z",
    });

    const data = `action=deliver&orderId=${orderId}&version=1`;
    const { replies, reply } = replyRecorder();
    const response = await webhook(reply)(
      webhookRequest({
        channelSecret: CHANNEL_SECRET,
        payload: webhookPayload([
          postbackEvent({
            webhookEventId: "01HACTIONRACE00000000000001",
            userId: SENDER,
            data,
            replyToken: "rt-race-1",
          }),
          postbackEvent({
            webhookEventId: "01HACTIONRACE00000000000002",
            userId: SENDER,
            data,
            replyToken: "rt-race-2",
          }),
        ]),
      }),
    );

    expect(await response.json()).toMatchObject({
      actioned: 1,
      stale: 1,
      postback: 2,
    });

    const order = await orderRow(orderId);
    expect(order.status).toBe("delivering");
    expect(order.version).toBe(2);
    expect(await historyRows()).toHaveLength(1);

    expect(replies).toHaveLength(2);
    expect(replies[0].messages[0].type).toBe("flex");
    expect(textMessages(replies[1].messages)[0]).toContain("เปลี่ยนไปแล้ว");
  });

  it("ออเดอร์ที่ไม่พบได้ข้อความแจ้งพร้อมลิสต์ใหม่", async () => {
    await seedLinkedStaff();

    const { replies, reply } = replyRecorder();
    const response = await sendPostback(
      "action=deliver&orderId=99999999-9999-4999-8999-999999999999&version=1",
      reply,
    );

    expect(await response.json()).toMatchObject({ actioned: 0, stale: 0 });
    expect(textMessages(replies[0].messages)[0]).toContain("ไม่พบออเดอร์นี้");
    expect(replies[0].messages.some((message) => message.type === "flex")).toBe(
      true,
    );
  });

  it("ข้อมูล postback ผิดรูปตอบข้อความและไม่เปลี่ยนสถานะ", async () => {
    await seedLinkedStaff();
    const orderId = await seedOrder({
      orderNumber: "261213-004",
      createdAt: "2026-12-13T02:00:00Z",
    });

    const { replies, reply } = replyRecorder();
    const response = await sendPostback("action=deliver", reply);

    expect(await response.json()).toMatchObject({ actioned: 0, stale: 0 });
    expect((await orderRow(orderId)).status).toBe("received");
    expect(textMessages(replies[0].messages)[0]).toContain("ไม่รู้จัก");

    const counts = await historyRows();
    expect(counts).toHaveLength(0);
  });
});

describe("ลิสต์กำลังส่ง", () => {
  it("postback list-delivering แสดงเฉพาะใบ Delivering พร้อมปุ่มส่งสำเร็จ", async () => {
    await seedLinkedStaff();
    await seedOrder({
      orderNumber: "261213-005",
      createdAt: "2026-12-13T01:00:00Z",
    });
    const deliveringId = await seedOrder({
      orderNumber: "261213-006",
      status: "delivering",
      version: 5,
      createdAt: "2026-12-13T02:00:00Z",
    });

    const { replies, reply } = replyRecorder();
    await sendPostback("action=list-delivering", reply);

    expect(replies).toHaveLength(1);
    const message = flexMessage(replies[0].messages);
    const text = bubbleTexts(message);

    expect(text).toContain("261213-006");
    expect(text).not.toContain("261213-005");
    expect(JSON.stringify(message)).toContain(
      `action=delivered&orderId=${deliveringId}&version=5`,
    );
  });

  it("คำสั่ง รายการกำลังส่ง ตอบลิสต์กำลังส่งและไม่สร้างออเดอร์", async () => {
    await seedLinkedStaff();
    await seedOrder({
      orderNumber: "261213-007",
      status: "delivering",
      createdAt: "2026-12-13T02:00:00Z",
    });

    const { replies, reply } = replyRecorder();
    const response = await sendText("  รายการกำลังส่ง  ", reply);

    expect(await response.json()).toMatchObject({
      listed: 1,
      recorded: 0,
      ignored: 0,
    });
    expect(bubbleTexts(flexMessage(replies[0].messages))).toContain(
      "261213-007",
    );

    const [count] = await sql<{ orders: number }[]>`
      select count(*)::int as orders from public.orders
    `;
    expect(count.orders).toBe(1);
  });

  it("ผู้ส่งที่ยังไม่ผูกกด postback แล้วถูกเพิกเฉย", async () => {
    const { replies, reply } = replyRecorder();

    const response = await sendPostback("action=list-delivering", reply, {
      userId: "Ustranger00000000000000000002",
    });

    expect(await response.json()).toMatchObject({ postback: 0, ignored: 1 });
    expect(replies).toHaveLength(0);
  });

  it("postback จากกลุ่มถูกเพิกเฉย", async () => {
    await seedLinkedStaff();
    const { replies, reply } = replyRecorder();

    const response = await sendPostback("action=list-received", reply, {
      sourceType: "group",
    });

    expect(await response.json()).toMatchObject({ postback: 0, ignored: 1 });
    expect(replies).toHaveLength(0);
  });
});
