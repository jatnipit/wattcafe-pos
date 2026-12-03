import { createClient } from "@supabase/supabase-js";
import { afterAll, beforeEach, describe, expect, it } from "vitest";

import { createSupabaseMessageStore } from "@/src/db/supabase-store";
import { createWebhookHandler } from "@/src/line/webhook-handler";
import { loadMatchDictionary } from "@/src/matching/dictionary";
import { listRecentOrders } from "@/src/orders/queries";

import { createTestSql, resetData } from "./support/db";
import {
  textMessageEvent,
  webhookPayload,
  webhookRequest,
  type TextMessageOverrides,
} from "./support/fixtures";

const CHANNEL_SECRET = "test-channel-secret";
const SENDER = "Ushop0000000000000000000000001";
const BASE_TIME = 1_790_000_000_000;

const sql = createTestSql();
const client = createClient(
  process.env.SUPABASE_URL as string,
  process.env.SUPABASE_SERVICE_ROLE_KEY as string,
  { auth: { persistSession: false, autoRefreshToken: false } },
);

function webhook() {
  return createWebhookHandler({
    channelSecret: CHANNEL_SECRET,
    store: createSupabaseMessageStore(client),
    loadDictionary: () => loadMatchDictionary(client),
  });
}

async function send(overrides: TextMessageOverrides) {
  const event = textMessageEvent(overrides);
  const response = await webhook()(
    webhookRequest({
      channelSecret: CHANNEL_SECRET,
      payload: webhookPayload([event]),
    }),
  );

  expect(response.status).toBe(200);
  return event;
}

type OrderRow = {
  id: string;
  order_number: string;
  status: string;
  sender_line_user_id: string | null;
  last_message_at: Date | null;
};

type ItemRow = {
  order_id: string;
  message_id: string | null;
  name: string;
  quantity: number;
  unit_price: number;
  line_total: number;
  options_snapshot: unknown;
};

async function listOrders(): Promise<OrderRow[]> {
  return sql<OrderRow[]>`
    select id, order_number, status, sender_line_user_id, last_message_at
    from public.orders
    order by created_at, order_number
  `;
}

async function listItems(): Promise<ItemRow[]> {
  return sql<ItemRow[]>`
    select order_id, message_id, name, quantity, unit_price, line_total,
           options_snapshot
    from public.order_items
    order by created_at
  `;
}

async function listMessages() {
  return sql<
    Array<{
      id: string;
      order_id: string | null;
      body: string;
      sent_at: Date;
    }>
  >`
    select id, order_id, body, sent_at
    from public.messages
    order by sent_at
  `;
}

beforeEach(async () => {
  await resetData(sql);
});

afterAll(async () => {
  await sql.end({ timeout: 5 });
});

describe("Draft Order จากข้อความ LINE", () => {
  it("โกโก้ปั่น 2 แก้ว ได้โกโก้ 35 + ปั่น 5 คูณ 2 เป็น 80 บาท", async () => {
    await send({
      webhookEventId: "01HORDER00000000000000000001",
      userId: SENDER,
      text: "โกโก้ปั่น 2 แก้วครับ",
      timestamp: BASE_TIME,
    });

    const orders = await listOrders();
    expect(orders).toHaveLength(1);
    expect(orders[0].status).toBe("draft");
    expect(orders[0].order_number).toMatch(/^\d{6}-\d{3}$/);
    expect(orders[0].sender_line_user_id).toBe(SENDER);

    const items = await listItems();
    expect(items).toHaveLength(1);
    expect(items[0]).toMatchObject({
      name: "โกโก้ปั่น",
      quantity: 2,
      unit_price: 4000,
      line_total: 8000,
    });

    const messages = await listMessages();
    expect(messages).toHaveLength(1);
    expect(messages[0].order_id).toBe(orders[0].id);
    expect(messages[0].body).toBe("โกโก้ปั่น 2 แก้วครับ");
  });

  it("โกโก้ปั่น ไม่ถูกนับเป็นโกโก้และปั่นสองรอบ", async () => {
    await send({
      webhookEventId: "01HORDER00000000000000000002",
      userId: SENDER,
      text: "โกโก้ปั่น",
      timestamp: BASE_TIME,
    });

    const items = await listItems();
    expect(items).toHaveLength(1);
    expect(items[0]).toMatchObject({
      name: "โกโก้ปั่น",
      quantity: 1,
      unit_price: 4000,
      line_total: 4000,
    });
  });

  it("สวัสดีครับ ยังได้ใบร่างพร้อมข้อความต้นฉบับ แต่ไม่มีรายการและยอดเป็น 0", async () => {
    await send({
      webhookEventId: "01HORDER00000000000000000003",
      userId: SENDER,
      text: "สวัสดีครับ",
      timestamp: BASE_TIME,
    });

    const orders = await listOrders();
    expect(orders).toHaveLength(1);

    const items = await listItems();
    expect(items).toHaveLength(0);

    const messages = await listMessages();
    expect(messages).toHaveLength(1);
    expect(messages[0].body).toBe("สวัสดีครับ");
    expect(messages[0].order_id).toBe(orders[0].id);

    const board = await listRecentOrders(client);
    expect(board).toHaveLength(1);
    expect(board[0].items).toEqual([]);
    expect(board[0].total).toBe(0);
    expect(board[0].messages[0].body).toBe("สวัสดีครับ");
  });

  it("ข้อความที่สองภายใน 10 วินาทีรวมเข้าใบเดิม", async () => {
    await send({
      webhookEventId: "01HORDER00000000000000000004",
      userId: SENDER,
      text: "โกโก้ปั่น 2 แก้ว",
      timestamp: BASE_TIME,
    });
    await send({
      webhookEventId: "01HORDER00000000000000000005",
      userId: SENDER,
      text: "ส่งบ้านเลขที่ 42",
      timestamp: BASE_TIME + 10_000,
    });

    const orders = await listOrders();
    expect(orders).toHaveLength(1);

    const messages = await listMessages();
    expect(messages).toHaveLength(2);
    expect(messages.every((message) => message.order_id === orders[0].id)).toBe(
      true,
    );
  });

  it("ข้อความที่ห่างเกิน 10 วินาทีแยกใบใหม่ และใช้ timestamp ของ LINE", async () => {
    await send({
      webhookEventId: "01HORDER00000000000000000006",
      userId: SENDER,
      text: "โกโก้ปั่น 1 แก้ว",
      timestamp: BASE_TIME,
    });
    // ประมวลผลติดกันทันที แต่ timestamp ของ LINE ห่าง 10.001 วินาที
    await send({
      webhookEventId: "01HORDER00000000000000000007",
      userId: SENDER,
      text: "ชาไทย 1 แก้ว",
      timestamp: BASE_TIME + 10_001,
    });

    const orders = await listOrders();
    expect(orders).toHaveLength(2);
    expect(orders[0].order_number.slice(0, 6)).toBe(
      orders[1].order_number.slice(0, 6),
    );
    expect(orders[0].order_number.endsWith("-001")).toBe(true);
    expect(orders[1].order_number.endsWith("-002")).toBe(true);
  });

  it("ไม่มีใบร่างที่เปิดอยู่แล้ว ข้อความใหม่สร้างใบใหม่เสมอ", async () => {
    await send({
      webhookEventId: "01HORDER00000000000000000008",
      userId: SENDER,
      text: "โกโก้ปั่น 1 แก้ว",
      timestamp: BASE_TIME,
    });

    await sql`update public.orders set status = 'received'`;

    await send({
      webhookEventId: "01HORDER00000000000000000009",
      userId: SENDER,
      text: "ชาไทย 1 แก้ว",
      timestamp: BASE_TIME + 5_000,
    });

    const orders = await listOrders();
    expect(orders).toHaveLength(2);
    expect(orders.map((order) => order.status)).toEqual(["received", "draft"]);
  });

  it("ใบร่างแสดงข้อความต้นฉบับทุกข้อความเรียงตามเวลาส่ง", async () => {
    // ส่งข้อความที่ timestamp ใหม่ก่อน แล้วตามด้วยข้อความที่เก่ากว่า
    await send({
      webhookEventId: "01HORDER00000000000000000010",
      userId: SENDER,
      text: "ข้อความที่สอง",
      timestamp: BASE_TIME + 5_000,
    });
    await send({
      webhookEventId: "01HORDER00000000000000000011",
      userId: SENDER,
      text: "ข้อความที่หนึ่ง",
      timestamp: BASE_TIME,
    });

    const board = await listRecentOrders(client);
    expect(board).toHaveLength(1);
    expect(board[0].messages.map((message) => message.body)).toEqual([
      "ข้อความที่หนึ่ง",
      "ข้อความที่สอง",
    ]);
  });

  it("เมนูที่ปิดขายไม่ถูกจับเป็นรายการใหม่", async () => {
    await sql`update public.menus set is_available = false where name = 'โกโก้'`;

    await send({
      webhookEventId: "01HORDER00000000000000000012",
      userId: SENDER,
      text: "โกโก้ปั่น 2 แก้ว",
      timestamp: BASE_TIME,
    });

    const orders = await listOrders();
    expect(orders).toHaveLength(1);

    const items = await listItems();
    expect(items).toHaveLength(0);
  });

  it("ข้อความหลายข้อความในใบเดียวสะสมรายการและยอดรวม", async () => {
    await send({
      webhookEventId: "01HORDER00000000000000000013",
      userId: SENDER,
      text: "โกโก้ปั่น 2 แก้ว",
      timestamp: BASE_TIME,
    });
    await send({
      webhookEventId: "01HORDER00000000000000000014",
      userId: SENDER,
      text: "ชาไทย 1 แก้ว",
      timestamp: BASE_TIME + 5_000,
    });

    const orders = await listOrders();
    expect(orders).toHaveLength(1);

    const items = await listItems();
    expect(items).toHaveLength(2);
    expect(items.map((item) => item.name).sort()).toEqual([
      "ชาไทย",
      "โกโก้ปั่น",
    ]);

    const board = await listRecentOrders(client);
    expect(board).toHaveLength(1);
    expect(board[0].items).toHaveLength(2);
    expect(board[0].total).toBe(8000 + 3000);
  });

  it("event ซ้ำไม่เพิ่มรายการซ้ำ", async () => {
    const payload = webhookPayload([
      textMessageEvent({
        webhookEventId: "01HORDER00000000000000000015",
        userId: SENDER,
        text: "โกโก้ปั่น 2 แก้ว",
        timestamp: BASE_TIME,
      }),
    ]);

    const first = await webhook()(
      webhookRequest({ channelSecret: CHANNEL_SECRET, payload }),
    );
    const second = await webhook()(
      webhookRequest({ channelSecret: CHANNEL_SECRET, payload }),
    );

    expect(first.status).toBe(200);
    expect(second.status).toBe(200);
    expect(await second.json()).toMatchObject({ duplicate: 1 });

    expect(await listOrders()).toHaveLength(1);
    expect(await listItems()).toHaveLength(1);
  });

  it("event ซ้ำเติม draft ให้ข้อความที่ค้างอยู่ได้", async () => {
    const event = {
      webhookEventId: "01HORDER00000000000000000016",
      userId: SENDER,
      text: "โกโก้ปั่น 2 แก้ว",
      timestamp: BASE_TIME,
    };

    await sql`
      insert into public.webhook_events (webhook_event_id, event_type)
      values (${event.webhookEventId}, 'message')
    `;
    await sql`
      insert into public.messages (
        webhook_event_id, sender_line_user_id, body, sent_at
      )
      values (
        ${event.webhookEventId}, ${event.userId}, ${event.text},
        ${new Date(event.timestamp)}
      )
    `;

    expect(await listOrders()).toHaveLength(0);

    await send(event);

    const orders = await listOrders();
    expect(orders).toHaveLength(1);

    const items = await listItems();
    expect(items).toHaveLength(1);
    expect(items[0].line_total).toBe(8000);
  });
});
