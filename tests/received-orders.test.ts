import { createClient } from "@supabase/supabase-js";
import { afterAll, beforeEach, describe, expect, it } from "vitest";

import { createSupabaseMessageStore } from "@/src/db/supabase-store";
import type { IntakeReplyTarget } from "@/src/line/intake-auto-reply";
import { loadMatchDictionary } from "@/src/matching/dictionary";
import { listRecentOrders } from "@/src/orders/queries";

import { createTestSql, resetData } from "./support/db";
import {
  textMessageEvent,
  webhookPayload,
  webhookRequest,
  type TextMessageOverrides,
} from "./support/fixtures";
import { createTestWebhook } from "./support/webhook";

const CHANNEL_SECRET = "test-channel-secret";
const SENDER = "Ushop0000000000000000000000001";
const BASE_TIME = 1_790_000_000_000;

const sql = createTestSql();
const client = createClient(
  process.env.SUPABASE_URL as string,
  process.env.SUPABASE_SERVICE_ROLE_KEY as string,
  { auth: { persistSession: false, autoRefreshToken: false } },
);

const store = createSupabaseMessageStore(client);

function webhook(scheduled: IntakeReplyTarget[] = []) {
  return createTestWebhook({
    channelSecret: CHANNEL_SECRET,
    store,
    loadDictionary: () => loadMatchDictionary(client),
    scheduleIntakeReply: (targets) => {
      scheduled.push(...targets);
    },
  });
}

async function send(
  overrides: TextMessageOverrides,
  scheduled: IntakeReplyTarget[] = [],
) {
  const event = textMessageEvent(overrides);
  const response = await webhook(scheduled)(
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
  intake_unmatched: boolean;
  intake_finalized_at: Date | null;
};

type ItemRow = {
  order_id: string;
  message_id: string | null;
  name: string;
  quantity: number;
  unit_price: number;
  line_total: number;
  intake_fallback: boolean;
  options_snapshot: unknown;
};

async function listOrders(): Promise<OrderRow[]> {
  return sql<OrderRow[]>`
    select id, order_number, status, sender_line_user_id, last_message_at,
           intake_unmatched, intake_finalized_at
    from public.orders
    order by created_at, order_number
  `;
}

async function listItems(): Promise<ItemRow[]> {
  return sql<ItemRow[]>`
    select order_id, message_id, name, quantity, unit_price, line_total,
           intake_fallback, options_snapshot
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

/** จำลองเวลาที่หน้าต่าง 5 วินาทีปิดแล้ว โดยอิงนาฬิกาของฐานข้อมูล */
async function afterWindow(): Promise<Date> {
  const [row] = await sql<{ at: Date }[]>`
    select now() + interval '20 seconds' as at
  `;
  return row.at;
}

beforeEach(async () => {
  await resetData(sql);
});

afterAll(async () => {
  await sql.end({ timeout: 5 });
});

describe("ข้อความ LINE สร้าง Received Order ทันที", () => {
  it("โกโก้ปั่น 2 แก้ว ได้ Received พร้อมเลขที่ รายการ และยอด 80 บาท", async () => {
    await send({
      webhookEventId: "01HORDER00000000000000000001",
      userId: SENDER,
      text: "โกโก้ปั่น 2 แก้วครับ",
      timestamp: BASE_TIME,
    });

    const orders = await listOrders();
    expect(orders).toHaveLength(1);
    expect(orders[0].status).toBe("received");
    expect(orders[0].order_number).toMatch(/^\d{6}-\d{3}$/);
    expect(orders[0].sender_line_user_id).toBe(SENDER);
    expect(orders[0].intake_unmatched).toBe(false);
    expect(orders[0].intake_finalized_at).toBeNull();

    const items = await listItems();
    expect(items).toHaveLength(1);
    expect(items[0]).toMatchObject({
      name: "โกโก้ปั่น",
      quantity: 2,
      unit_price: 4000,
      line_total: 8000,
      intake_fallback: false,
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

  it("ข้อความติดกันภายใน 5 วินาทีรวมเป็นใบเดียวและยังไม่เติม fallback", async () => {
    await send({
      webhookEventId: "01HORDER00000000000000000003",
      userId: SENDER,
      text: "สวัสดีครับ",
      timestamp: BASE_TIME,
    });
    await send({
      webhookEventId: "01HORDER00000000000000000004",
      userId: SENDER,
      text: "ขอบคุณครับ",
      timestamp: BASE_TIME + 5_000,
    });

    const orders = await listOrders();
    expect(orders).toHaveLength(1);
    expect(orders[0].intake_unmatched).toBe(true);

    // ระหว่างหน้าต่างยังไม่ปิด ต้องไม่มีรายการปลอม
    expect(await listItems()).toHaveLength(0);

    const board = await listRecentOrders(client);
    expect(board).toHaveLength(1);
    expect(board[0].unmatched).toBe(true);
    expect(board[0].items).toEqual([]);

    const result = await store.finalizeIntake({
      orderId: orders[0].id,
      at: await afterWindow(),
    });
    expect(result).toMatchObject({ outcome: "ok", fallbackCreated: true });

    const items = await listItems();
    expect(items).toHaveLength(1);
    expect(items[0]).toMatchObject({
      name: "สวัสดีครับ",
      quantity: 1,
      unit_price: 3000,
      line_total: 3000,
      intake_fallback: true,
    });

    const [finalized] = await listOrders();
    expect(finalized.intake_unmatched).toBe(true);
    expect(finalized.intake_finalized_at).not.toBeNull();
  });

  it("finalize ซ้ำไม่เพิ่มรายการ fallback และไม่แตะหน้าต่างที่ปิดแล้ว", async () => {
    await send({
      webhookEventId: "01HORDER00000000000000000005",
      userId: SENDER,
      text: "หวัดดีครับ",
      timestamp: BASE_TIME,
    });

    const [order] = await listOrders();
    const first = await store.finalizeIntake({
      orderId: order.id,
      at: await afterWindow(),
    });
    expect(first).toMatchObject({ outcome: "ok", fallbackCreated: true });

    const second = await store.finalizeIntake({
      orderId: order.id,
      at: await afterWindow(),
    });
    expect(second).toMatchObject({
      outcome: "already_finalized",
      fallbackCreated: false,
    });

    expect(await listItems()).toHaveLength(1);
  });

  it("finalize ก่อนหน้าต่างปิดได้ not_due และไม่สร้างรายการ", async () => {
    await send({
      webhookEventId: "01HORDER00000000000000000006",
      userId: SENDER,
      text: "สวัสดีตอนเช้า",
      timestamp: BASE_TIME,
    });

    const [order] = await listOrders();
    const result = await store.finalizeIntake({ orderId: order.id });

    expect(result).toMatchObject({ outcome: "not_due", fallbackCreated: false });
    expect(await listItems()).toHaveLength(0);
  });

  it("ข้อความที่ห่างเกิน 5 วินาทีแยกใบใหม่ และใช้ timestamp ของ LINE", async () => {
    await send({
      webhookEventId: "01HORDER00000000000000000007",
      userId: SENDER,
      text: "โกโก้ปั่น 1 แก้ว",
      timestamp: BASE_TIME,
    });
    // ประมวลผลติดกันทันที แต่ timestamp ของ LINE ห่าง 5.001 วินาที
    await send({
      webhookEventId: "01HORDER00000000000000000008",
      userId: SENDER,
      text: "ชาไทย 1 แก้ว",
      timestamp: BASE_TIME + 5_001,
    });

    const orders = await listOrders();
    expect(orders).toHaveLength(2);
    expect(orders.map((order) => order.status)).toEqual(["received", "received"]);
    expect(orders[0].order_number.slice(0, 6)).toBe(
      orders[1].order_number.slice(0, 6),
    );
    expect(orders[0].order_number.endsWith("-001")).toBe(true);
    expect(orders[1].order_number.endsWith("-002")).toBe(true);
  });

  it("ข้อความที่มาช้าแต่ยังอยู่ในหน้าต่างต่อเข้าใบที่ปิดแล้วและลบ fallback เดิม", async () => {
    await send({
      webhookEventId: "01HORDER00000000000000000009",
      userId: SENDER,
      text: "สวัสดีครับ",
      timestamp: BASE_TIME,
    });

    const [order] = await listOrders();
    await store.finalizeIntake({ orderId: order.id, at: await afterWindow() });
    expect(await listItems()).toHaveLength(1);

    // ข้อความที่สองมาถึงทีหลัง แต่ LINE timestamp ยังอยู่ในหน้าต่างเดิม
    await send({
      webhookEventId: "01HORDER00000000000000000010",
      userId: SENDER,
      text: "ขอบคุณครับ",
      timestamp: BASE_TIME + 5_000,
    });

    expect(await listOrders()).toHaveLength(1);
    // fallback เดิมถูกลบและรอ finalize รอบใหม่
    expect(await listItems()).toHaveLength(0);

    await store.finalizeIntake({ orderId: order.id, at: await afterWindow() });
    const items = await listItems();
    expect(items).toHaveLength(1);
    expect(items[0]).toMatchObject({ name: "สวัสดีครับ", intake_fallback: true });
  });

  it("ข้อความที่มีรายการจริงมาช้าแทน fallback เดิมและยอดไม่ซ้ำ", async () => {
    await send({
      webhookEventId: "01HORDER00000000000000000011",
      userId: SENDER,
      text: "สวัสดีครับ",
      timestamp: BASE_TIME,
    });

    const [order] = await listOrders();
    await store.finalizeIntake({ orderId: order.id, at: await afterWindow() });
    expect(await listItems()).toHaveLength(1);

    await send({
      webhookEventId: "01HORDER00000000000000000012",
      userId: SENDER,
      text: "โกโก้ปั่น 2 แก้ว",
      timestamp: BASE_TIME + 5_000,
    });

    const [updated] = await listOrders();
    expect(updated.intake_unmatched).toBe(false);
    expect(updated.intake_finalized_at).toBeNull();

    const items = await listItems();
    expect(items).toHaveLength(1);
    expect(items[0]).toMatchObject({
      name: "โกโก้ปั่น",
      quantity: 2,
      line_total: 8000,
      intake_fallback: false,
    });

    await store.finalizeIntake({ orderId: order.id, at: await afterWindow() });
    expect(await listItems()).toHaveLength(1);
  });

  it("ใบที่จับเมนูไม่ได้มีป้าย unmatched บนกระดานและในข้อมูลที่คืนกลับ", async () => {
    await send({
      webhookEventId: "01HORDER00000000000000000013",
      userId: SENDER,
      text: "สวัสดีครับ",
      timestamp: BASE_TIME,
    });

    const [order] = await listOrders();
    expect(order.intake_unmatched).toBe(true);

    const board = await listRecentOrders(client);
    expect(board).toHaveLength(1);
    expect(board[0].unmatched).toBe(true);

    await store.finalizeIntake({ orderId: order.id, at: await afterWindow() });
    const after = await listRecentOrders(client);
    expect(after[0].unmatched).toBe(true);
    expect(after[0].items).toHaveLength(1);
    expect(after[0].items[0].name).toBe("สวัสดีครับ");
    expect(after[0].total).toBe(3000);
  });

  it("ข้อความหลายข้อความในใบเดียวสะสมรายการและยอดรวม", async () => {
    await send({
      webhookEventId: "01HORDER00000000000000000014",
      userId: SENDER,
      text: "โกโก้ปั่น 2 แก้ว",
      timestamp: BASE_TIME,
    });
    await send({
      webhookEventId: "01HORDER00000000000000000015",
      userId: SENDER,
      text: "ชาไทย 1 แก้ว",
      timestamp: BASE_TIME + 5_000,
    });

    const orders = await listOrders();
    expect(orders).toHaveLength(1);
    expect(orders[0].intake_unmatched).toBe(false);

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

  it("เมนูที่ปิดขายไม่ถูกจับเป็นรายการ", async () => {
    await sql`update public.menus set is_available = false where name = 'โกโก้'`;

    await send({
      webhookEventId: "01HORDER00000000000000000016",
      userId: SENDER,
      text: "โกโก้ปั่น 2 แก้ว",
      timestamp: BASE_TIME,
    });

    const orders = await listOrders();
    expect(orders).toHaveLength(1);
    expect(orders[0].intake_unmatched).toBe(true);
    expect(await listItems()).toHaveLength(0);
  });

  it("event ซ้ำไม่เพิ่มรายการซ้ำ", async () => {
    const payload = webhookPayload([
      textMessageEvent({
        webhookEventId: "01HORDER00000000000000000017",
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

  it("event ซ้ำเติมใบให้ข้อความที่ค้างอยู่ได้", async () => {
    const event = {
      webhookEventId: "01HORDER00000000000000000018",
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
    expect(orders[0].status).toBe("received");

    const items = await listItems();
    expect(items).toHaveLength(1);
    expect(items[0].line_total).toBe(8000);
  });

  it("จองสิทธิ์ตอบอัตโนมัติได้ครั้งเดียวและต้องหลังปิดหน้าต่างแล้ว", async () => {
    await send({
      webhookEventId: "01HORDER00000000000000000021",
      userId: SENDER,
      text: "โกโก้ปั่น 1 แก้ว",
      timestamp: BASE_TIME,
    });

    const [order] = await listOrders();

    // ยังไม่ปิดหน้าต่าง: ยังตอบไม่ได้
    expect(await store.claimIntakeReply(order.id)).toBe(false);

    await store.finalizeIntake({ orderId: order.id, at: await afterWindow() });

    expect(await store.claimIntakeReply(order.id)).toBe(true);
    expect(await store.claimIntakeReply(order.id)).toBe(false);
  });

  it("webhook ตั้งเวลาปิดหน้าต่างให้ทุกใบที่ข้อความแตะ", async () => {
    const scheduled: IntakeReplyTarget[] = [];

    await send(
      {
        webhookEventId: "01HORDER00000000000000000019",
        userId: SENDER,
        text: "โกโก้ปั่น 1 แก้ว",
        timestamp: BASE_TIME,
        replyToken: "rt-first",
      },
      scheduled,
    );
    await send(
      {
        webhookEventId: "01HORDER00000000000000000020",
        userId: SENDER,
        text: "ชาไทย 1 แก้ว",
        timestamp: BASE_TIME + 20_000,
        replyToken: "rt-second",
      },
      scheduled,
    );

    const orders = await listOrders();
    expect(orders).toHaveLength(2);
    expect(new Set(scheduled.map((target) => target.orderId))).toEqual(
      new Set(orders.map((order) => order.id)),
    );
    expect(scheduled.map((target) => target.replyToken)).toEqual([
      "rt-first",
      "rt-second",
    ]);
  });

  it("หลาย event ต่อเข้าใบเดียวใช้ reply token ของข้อความล่าสุด", async () => {
    const scheduled: IntakeReplyTarget[] = [];
    const events = [
      textMessageEvent({
        webhookEventId: "01HORDER00000000000000000022",
        userId: SENDER,
        text: "โกโก้ปั่น 1 แก้ว",
        timestamp: BASE_TIME,
        replyToken: "rt-older",
      }),
      textMessageEvent({
        webhookEventId: "01HORDER00000000000000000023",
        userId: SENDER,
        text: "ชาไทย 1 แก้ว",
        timestamp: BASE_TIME + 5_000,
        replyToken: "rt-latest",
      }),
    ];

    const response = await webhook(scheduled)(
      webhookRequest({
        channelSecret: CHANNEL_SECRET,
        payload: webhookPayload(events),
      }),
    );

    expect(response.status).toBe(200);
    expect(await listOrders()).toHaveLength(1);
    expect(scheduled).toEqual([
      {
        orderId: expect.any(String),
        replyToken: "rt-latest",
        chatId: SENDER,
      },
    ]);
  });

});
