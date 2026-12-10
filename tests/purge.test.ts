import { createClient } from "@supabase/supabase-js";
import { afterAll, beforeEach, describe, expect, it } from "vitest";

import { createSupabaseMessageStore } from "@/src/db/supabase-store";
import { createWebhookHandler } from "@/src/line/webhook-handler";
import { loadMatchDictionary } from "@/src/matching/dictionary";
import { runDailyPurge } from "@/src/orders/purge";
import { getDailyReport, todayInBangkok } from "@/src/reports/daily";

import { createTestSql, resetData } from "./support/db";
import {
  textMessageEvent,
  webhookPayload,
  webhookRequest,
} from "./support/fixtures";

const CHANNEL_SECRET = "test-channel-secret";
const DAY_MS = 24 * 60 * 60 * 1000;

const sql = createTestSql();
const client = createClient(
  process.env.SUPABASE_URL as string,
  process.env.SUPABASE_SERVICE_ROLE_KEY as string,
  { auth: { persistSession: false, autoRefreshToken: false } },
);

let orderSequence = 0;
let eventSequence = 0;

function daysAgo(days: number): Date {
  return new Date(Date.now() - days * DAY_MS);
}

function nextOrderNumber(): string {
  orderSequence += 1;
  return `PURGE-${orderSequence.toString().padStart(4, "0")}`;
}

function nextEventId(): string {
  eventSequence += 1;
  return `purge-event-${eventSequence.toString().padStart(4, "0")}`;
}

function webhook() {
  return createWebhookHandler({
    channelSecret: CHANNEL_SECRET,
    store: createSupabaseMessageStore(client),
    loadDictionary: () => loadMatchDictionary(client),
    runPurge: () => runDailyPurge(client),
  });
}

async function sendText(eventId: string, text: string) {
  return webhook()(
    webhookRequest({
      channelSecret: CHANNEL_SECRET,
      payload: webhookPayload([
        textMessageEvent({ webhookEventId: eventId, text }),
      ]),
    }),
  );
}

type InsertOrderInput = {
  status?: "received" | "delivering" | "delivered" | "cancelled";
  createdAt?: Date;
  deliveredAt?: Date | null;
  cancelledAt?: Date | null;
  deletedAt?: Date | null;
};

async function insertOrder(input: InsertOrderInput = {}): Promise<string> {
  const [row] = await sql<{ id: string }[]>`
    insert into public.orders (
      order_number,
      status,
      source,
      created_at,
      delivered_at,
      cancelled_at,
      deleted_at
    )
    values (
      ${nextOrderNumber()},
      ${input.status ?? "received"}::public.order_status,
      'manual'::public.order_source,
      ${input.createdAt ?? new Date()},
      ${input.deliveredAt ?? null},
      ${input.cancelledAt ?? null},
      ${input.deletedAt ?? null}
    )
    returning id
  `;

  return row.id;
}

async function insertItem(
  orderId: string,
  options: { messageId?: string | null; unitPrice?: number } = {},
): Promise<void> {
  await sql`
    insert into public.order_items (
      order_id,
      message_id,
      name,
      quantity,
      unit_price
    )
    values (
      ${orderId},
      ${options.messageId ?? null},
      'ชาไทย',
      1,
      ${options.unitPrice ?? 3000}
    )
  `;
}

async function insertMessage(
  options: { receivedAt?: Date; orderId?: string | null } = {},
): Promise<string> {
  const eventId = nextEventId();
  const sentAt = options.receivedAt ?? new Date();

  await sql`
    insert into public.webhook_events (webhook_event_id, event_type)
    values (${eventId}, 'message')
  `;

  const [row] = await sql<{ id: string }[]>`
    insert into public.messages (
      webhook_event_id,
      sender_line_user_id,
      body,
      sent_at,
      received_at,
      order_id
    )
    values (
      ${eventId},
      'Upurge000000000000000000000001',
      'ข้อความเก่า',
      ${sentAt},
      ${options.receivedAt ?? new Date()},
      ${options.orderId ?? null}
    )
    returning id
  `;

  return row.id;
}

async function insertPayment(orderId: string, paidAt: Date): Promise<void> {
  await sql`
    insert into public.payment (order_id, status, method, paid_at)
    values (
      ${orderId},
      'paid'::public.payment_status,
      'cash'::public.payment_method,
      ${paidAt}
    )
  `;
}

async function orderExists(id: string): Promise<boolean> {
  const rows = await sql`select 1 from public.orders where id = ${id}`;
  return rows.length > 0;
}

async function messageExists(id: string): Promise<boolean> {
  const rows = await sql`select 1 from public.messages where id = ${id}`;
  return rows.length > 0;
}

async function purgeRunCount(): Promise<number> {
  const [row] = await sql<{ count: number }[]>`
    select count(*)::int as count from public.purge_runs
  `;
  return row.count;
}

beforeEach(async () => {
  await resetData(sql);
  orderSequence = 0;
  eventSequence = 0;
});

afterAll(async () => {
  await sql.end({ timeout: 5 });
});

describe("รอบล้างข้อมูลรายวัน", () => {
  it("webhook แรกของวันรันล้างและบันทึก purge_runs; webhook ถัดไปข้าม", async () => {
    const firstTrash = await insertOrder({
      createdAt: daysAgo(60),
      deletedAt: daysAgo(46),
    });

    const first = await sendText("purge-webhook-1", "โกโก้ปั่น 1 แก้ว");
    expect(first.status).toBe(200);
    expect(await orderExists(firstTrash)).toBe(false);

    const [run] = await sql<{ purge_date: string; deleted: unknown }[]>`
      select purge_date::text as purge_date, deleted
      from public.purge_runs
    `;
    expect(run.purge_date).toBe(todayInBangkok());

    // ข้อมูลที่เพิ่งเข้าเงื่อนไขหลังรอบแรกต้องรอถึงรอบของพรุ่งนี้
    const laterTrash = await insertOrder({
      createdAt: daysAgo(60),
      deletedAt: daysAgo(46),
    });

    const second = await sendText("purge-webhook-2", "ชาไทยเย็น 1 แก้ว");
    expect(second.status).toBe(200);
    expect(await orderExists(laterTrash)).toBe(true);
    expect(await purgeRunCount()).toBe(1);
  });

  it("dry-run รายงานจำนวนแยกหมวดโดยไม่ลบและไม่บันทึก purge_runs", async () => {
    const trash = await insertOrder({
      createdAt: daysAgo(60),
      deletedAt: daysAgo(46),
    });
    // ใบ received ที่ยังไม่ปิดงานไม่ถูกล้างตามรอบ 45 วัน
    const oldReceived = await insertOrder({ createdAt: daysAgo(46) });
    await insertItem(oldReceived);
    const recentReceived = await insertOrder({ createdAt: daysAgo(44) });
    const oldDelivered = await insertOrder({
      status: "delivered",
      createdAt: daysAgo(400),
      deliveredAt: daysAgo(399),
    });
    const oldCancelled = await insertOrder({
      status: "cancelled",
      createdAt: daysAgo(500),
      cancelledAt: daysAgo(499),
    });
    const recentDelivered = await insertOrder({
      status: "delivered",
      createdAt: daysAgo(300),
      deliveredAt: daysAgo(299),
    });
    const oldMessage = await insertMessage({ receivedAt: daysAgo(46) });
    const recentMessage = await insertMessage({ receivedAt: daysAgo(44) });

    const dry = await runDailyPurge(client, { dryRun: true });

    expect(dry).toMatchObject({
      skipped: false,
      dryRun: true,
      purgeDate: todayInBangkok(),
      counts: {
        messages: 1,
        trashOrders: 1,
        completedOrders: 2,
      },
      deleted: {
        messages: 0,
        trashOrders: 0,
        completedOrders: 0,
      },
    });

    for (const id of [
      trash,
      oldReceived,
      recentReceived,
      oldDelivered,
      oldCancelled,
      recentDelivered,
    ]) {
      expect(await orderExists(id)).toBe(true);
    }
    expect(await messageExists(oldMessage)).toBe(true);
    expect(await messageExists(recentMessage)).toBe(true);
    expect(await purgeRunCount()).toBe(0);

    const actual = await runDailyPurge(client);

    expect(actual).toMatchObject({
      skipped: false,
      dryRun: false,
      purgeDate: todayInBangkok(),
      counts: dry.counts,
      deleted: dry.counts,
    });

    expect(await orderExists(trash)).toBe(false);
    expect(await orderExists(oldDelivered)).toBe(false);
    expect(await orderExists(oldCancelled)).toBe(false);
    expect(await orderExists(oldReceived)).toBe(true);
    expect(await orderExists(recentReceived)).toBe(true);
    expect(await orderExists(recentDelivered)).toBe(true);
    expect(await messageExists(oldMessage)).toBe(false);
    expect(await messageExists(recentMessage)).toBe(true);
    expect(await purgeRunCount()).toBe(1);
  });

  it("ลบข้อความดิบไม่ทำให้ออเดอร์และรายการหาย", async () => {
    const order = await insertOrder({
      status: "delivered",
      createdAt: daysAgo(10),
      deliveredAt: daysAgo(9),
    });
    const message = await insertMessage({
      receivedAt: daysAgo(46),
      orderId: order,
    });
    await insertItem(order, { messageId: message });

    await runDailyPurge(client);

    expect(await messageExists(message)).toBe(false);
    expect(await orderExists(order)).toBe(true);

    const items = await sql<{ message_id: string | null }[]>`
      select message_id from public.order_items where order_id = ${order}
    `;
    expect(items).toHaveLength(1);
    expect(items[0].message_id).toBeNull();
  });

  it("ไม่ลบออเดอร์ที่ชำระในปีปัจจุบันและยอดขายวันนี้ไม่เปลี่ยน", async () => {
    // สร้างและส่งนานกว่า 1 ปี แต่เพิ่งเก็บเงินวันนี้ จึงต้องเก็บไว้
    const paidNow = await insertOrder({
      status: "delivered",
      createdAt: daysAgo(400),
      deliveredAt: daysAgo(399),
    });
    await insertItem(paidNow, { unitPrice: 5000 });
    await insertPayment(paidNow, new Date());

    // เก่าจริงทุกเหตุการณ์ จึงถูกลบและไม่กระทบยอดของวันนี้
    const trulyOld = await insertOrder({
      status: "delivered",
      createdAt: daysAgo(800),
      deliveredAt: daysAgo(799),
    });
    await insertItem(trulyOld, { unitPrice: 7000 });
    await insertPayment(trulyOld, daysAgo(799));

    const before = await getDailyReport(client, { date: todayInBangkok() });
    expect(before.summary.salesTotal).toBe(5000);

    await runDailyPurge(client);

    expect(await orderExists(paidNow)).toBe(true);
    expect(await orderExists(trulyOld)).toBe(false);

    const after = await getDailyReport(client, { date: todayInBangkok() });
    expect(after.summary.salesTotal).toBe(5000);
    expect(after.sales.map((order) => order.id)).toEqual([paidNow]);
  });

  it("ลบออเดอร์ในถังขยะเฉพาะที่ deleted_at ครบ 45 วัน", async () => {
    const oldTrash = await insertOrder({
      createdAt: daysAgo(60),
      deletedAt: daysAgo(46),
    });
    const recentTrash = await insertOrder({
      createdAt: new Date(),
      deletedAt: daysAgo(44),
    });
    const todayTrash = await insertOrder({
      createdAt: new Date(),
      deletedAt: new Date(),
    });

    await runDailyPurge(client);

    expect(await orderExists(oldTrash)).toBe(false);
    expect(await orderExists(recentTrash)).toBe(true);
    expect(await orderExists(todayTrash)).toBe(true);
  });

  it("คำขอตรวจสอบ webhook ที่ไม่มี event ไม่รันงานล้าง", async () => {
    const trash = await insertOrder({
      createdAt: daysAgo(60),
      deletedAt: daysAgo(46),
    });

    const response = await webhook()(
      webhookRequest({
        channelSecret: CHANNEL_SECRET,
        payload: { destination: "Udestination", events: [] },
      }),
    );

    expect(response.status).toBe(200);
    expect(await orderExists(trash)).toBe(true);
    expect(await purgeRunCount()).toBe(0);
  });

  it("event ที่ไม่ใช่ข้อความไม่ทำให้รอบล้างทำงาน", async () => {
    const trash = await insertOrder({
      createdAt: daysAgo(60),
      deletedAt: daysAgo(46),
    });

    const follow = {
      type: "follow",
      webhookEventId: "purge-follow-event",
      timestamp: 1_790_000_000_000,
      source: { type: "user", userId: "Upurge000000000000000000000001" },
    };

    const response = await webhook()(
      webhookRequest({
        channelSecret: CHANNEL_SECRET,
        payload: webhookPayload([follow]),
      }),
    );

    expect(response.status).toBe(200);
    expect(await orderExists(trash)).toBe(true);
    expect(await purgeRunCount()).toBe(0);
  });
});
