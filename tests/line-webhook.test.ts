import { createClient } from "@supabase/supabase-js";
import { afterAll, beforeEach, describe, expect, it } from "vitest";

import { createSupabaseMessageStore } from "@/src/db/supabase-store";
import type { IntakeReplyTarget } from "@/src/line/intake-auto-reply";
import { loadMatchDictionary } from "@/src/matching/dictionary";
import { listRecentMessages } from "@/src/messages/queries";

import { createTestSql, resetData } from "./support/db";
import {
  postbackEvent,
  textMessageEvent,
  webhookPayload,
  webhookRequest,
} from "./support/fixtures";
import { createTestWebhook } from "./support/webhook";

const CHANNEL_SECRET = "test-channel-secret";

const sql = createTestSql();
const client = createClient(
  process.env.SUPABASE_URL as string,
  process.env.SUPABASE_SERVICE_ROLE_KEY as string,
  { auth: { persistSession: false, autoRefreshToken: false } },
);

function webhook() {
  return createTestWebhook({
    channelSecret: CHANNEL_SECRET,
    store: createSupabaseMessageStore(client),
    loadDictionary: () => loadMatchDictionary(client),
  });
}

async function rowCounts() {
  const [row] = await sql<
    { events: number; messages: number; customers: number }[]
  >`
    select
      (select count(*)::int from public.webhook_events) as events,
      (select count(*)::int from public.messages) as messages,
      (select count(*)::int from public.customers) as customers
  `;

  return { events: row.events, messages: row.messages, customers: row.customers };
}

/** ตั้ง env ของ LINE ชั่วคราวแล้วคืนค่าเดิมให้ครบทุกตัวแม้เทสต์ล้ม */
async function withLineEnv(
  values: { token: string | null; pepper: string | null },
  run: () => Promise<Response>,
): Promise<Response> {
  const previous = {
    secret: process.env.LINE_CHANNEL_SECRET,
    token: process.env.LINE_CHANNEL_ACCESS_TOKEN,
    pepper: process.env.LINE_LINK_CODE_PEPPER,
    appBaseUrl: process.env.APP_BASE_URL,
  };

  process.env.LINE_CHANNEL_SECRET = CHANNEL_SECRET;
  process.env.APP_BASE_URL = "https://test.example";

  if (values.token === null) {
    delete process.env.LINE_CHANNEL_ACCESS_TOKEN;
  } else {
    process.env.LINE_CHANNEL_ACCESS_TOKEN = values.token;
  }

  if (values.pepper === null) {
    delete process.env.LINE_LINK_CODE_PEPPER;
  } else {
    process.env.LINE_LINK_CODE_PEPPER = values.pepper;
  }

  try {
    return await run();
  } finally {
    for (const [name, value] of [
      ["LINE_CHANNEL_SECRET", previous.secret],
      ["LINE_CHANNEL_ACCESS_TOKEN", previous.token],
      ["LINE_LINK_CODE_PEPPER", previous.pepper],
      ["APP_BASE_URL", previous.appBaseUrl],
    ] as const) {
      if (value === undefined) {
        delete process.env[name];
      } else {
        process.env[name] = value;
      }
    }
  }
}

beforeEach(async () => {
  await resetData(sql);
});

afterAll(async () => {
  await sql.end({ timeout: 5 });
});

describe("POST /api/line/webhook", () => {
  it("บันทึกข้อความใหม่ที่ลายเซ็นถูกต้องและพาไปขึ้นกระดาน", async () => {
    const event = textMessageEvent();
    const response = await webhook()(
      webhookRequest({
        channelSecret: CHANNEL_SECRET,
        payload: webhookPayload([event]),
      }),
    );

    expect(response.status).toBe(200);
    expect(await response.json()).toMatchObject({ recorded: 1 });

    const board = await listRecentMessages(client);
    expect(board).toHaveLength(1);
    expect(board[0].body).toBe("โกโก้ปั่น 2 แก้วครับ");
    expect(board[0].senderLineUserId).toBe(event.source.userId);

    const [message] = await sql<{ sent_at: Date; sender_line_user_id: string }[]>`
      select sent_at, sender_line_user_id
      from public.messages
    `;
    expect(message.sent_at.toISOString()).toBe(
      new Date(event.timestamp).toISOString(),
    );
    expect(message.sender_line_user_id).toBe(event.source.userId);
  });

  it("เก็บผู้ส่งบนแถวข้อความและไม่สร้างแถวลูกค้า", async () => {
    const sender = "Ushop0000000000000000000000001";

    for (const [index, text] of ["โกโก้ปั่น 2 แก้ว", "ส่งบ้านเลขที่ 42"].entries()) {
      const response = await webhook()(
        webhookRequest({
          channelSecret: CHANNEL_SECRET,
          payload: webhookPayload([
            textMessageEvent({
              webhookEventId: `01HTESTSENDER00000000000000${index}`,
              userId: sender,
              text,
              timestamp: 1_790_000_000_000 + index * 5_000,
            }),
          ]),
        }),
      );
      expect(response.status).toBe(200);
    }

    expect(await rowCounts()).toEqual({ events: 2, messages: 2, customers: 0 });

    const rows = await sql<{ sender_line_user_id: string }[]>`
      select sender_line_user_id from public.messages order by sent_at
    `;
    expect(rows.map((row) => row.sender_line_user_id)).toEqual([sender, sender]);
  });

  it("ปฏิเสธลายเซ็นที่ไม่ถูกต้องโดยไม่เขียนข้อมูลใดเลย", async () => {
    const response = await webhook()(
      webhookRequest({
        channelSecret: CHANNEL_SECRET,
        payload: webhookPayload([textMessageEvent()]),
        signature: "this-is-not-the-right-signature",
      }),
    );

    expect(response.status).toBe(400);
    expect(await rowCounts()).toEqual({ events: 0, messages: 0, customers: 0 });
  });

  it("ปฏิเสธคำขอที่ไม่มี header ลายเซ็น", async () => {
    const response = await webhook()(
      webhookRequest({
        channelSecret: CHANNEL_SECRET,
        payload: webhookPayload([textMessageEvent()]),
        signature: null,
      }),
    );

    expect(response.status).toBe(400);
    expect(await rowCounts()).toEqual({ events: 0, messages: 0, customers: 0 });
  });

  it("ตอบ 200 แต่ไม่เก็บซ้ำเมื่อ event เดิมถูกส่งมาอีกครั้ง", async () => {
    const payload = webhookPayload([textMessageEvent()]);

    const first = await webhook()(
      webhookRequest({ channelSecret: CHANNEL_SECRET, payload }),
    );
    const second = await webhook()(
      webhookRequest({ channelSecret: CHANNEL_SECRET, payload }),
    );

    expect(first.status).toBe(200);
    expect(second.status).toBe(200);
    expect(await second.json()).toMatchObject({ duplicate: 1 });
    expect(await rowCounts()).toEqual({ events: 1, messages: 1, customers: 0 });
  });

  it("ตอบ 200 ให้คำขอตรวจสอบ webhook ที่ไม่มี event", async () => {
    const response = await webhook()(
      webhookRequest({
        channelSecret: CHANNEL_SECRET,
        payload: { destination: "Udestination", events: [] },
      }),
    );

    expect(response.status).toBe(200);
    expect(await rowCounts()).toEqual({ events: 0, messages: 0, customers: 0 });
  });

  it("ตั้งเวลาตอบอัตโนมัติเฉพาะข้อความออเดอร์ ไม่รวมคำสั่งและ postback", async () => {
    const scheduled: IntakeReplyTarget[] = [];
    const handler = createTestWebhook({
      channelSecret: CHANNEL_SECRET,
      store: createSupabaseMessageStore(client),
      loadDictionary: () => loadMatchDictionary(client),
      scheduleIntakeReply: (targets) => {
        scheduled.push(...targets);
      },
    });

    await handler(
      webhookRequest({
        channelSecret: CHANNEL_SECRET,
        payload: webhookPayload([
          textMessageEvent({
            webhookEventId: "01HSCHEDULE00000000000000001",
            text: "โกโก้ปั่น 1 แก้ว",
            replyToken: "rt-order",
          }),
        ]),
      }),
    );

    expect(scheduled).toEqual([
      {
        orderId: expect.any(String),
        replyToken: "rt-order",
        chatId: "Utest0000000000000000000000001",
      },
    ]);

    await handler(
      webhookRequest({
        channelSecret: CHANNEL_SECRET,
        payload: webhookPayload([
          textMessageEvent({
            webhookEventId: "01HSCHEDULE00000000000000002",
            text: "รายการออเดอร์",
            timestamp: 1_790_000_010_000,
            replyToken: "rt-list",
          }),
        ]),
      }),
    );
    await handler(
      webhookRequest({
        channelSecret: CHANNEL_SECRET,
        payload: webhookPayload([
          textMessageEvent({
            webhookEventId: "01HSCHEDULE00000000000000003",
            text: "ผูก 123456",
            timestamp: 1_790_000_020_000,
            replyToken: "rt-link",
          }),
        ]),
      }),
    );
    await handler(
      webhookRequest({
        channelSecret: CHANNEL_SECRET,
        payload: webhookPayload([
          postbackEvent({
            webhookEventId: "01HSCHEDULE00000000000000004",
            replyToken: "rt-postback",
          }),
        ]),
      }),
    );

    expect(scheduled).toHaveLength(1);
  });

  it("เพิกเฉย event ที่ไม่ใช่ข้อความตัวอักษร", async () => {
    const follow = {
      type: "follow",
      webhookEventId: "01HTESTFOLLOW00000000000001",
      timestamp: 1_790_000_000_000,
      source: { type: "user", userId: "Utest0000000000000000000000001" },
    };

    const response = await webhook()(
      webhookRequest({
        channelSecret: CHANNEL_SECRET,
        payload: webhookPayload([follow]),
      }),
    );

    expect(response.status).toBe(200);
    expect(await response.json()).toMatchObject({ ignored: 1 });
    expect(await rowCounts()).toEqual({ events: 0, messages: 0, customers: 0 });
  });

  it("รับ postback จากผู้ผูกและไม่สร้างออเดอร์หรือข้อความ", async () => {
    const response = await webhook()(
      webhookRequest({
        channelSecret: CHANNEL_SECRET,
        payload: webhookPayload([
          postbackEvent({ data: "action=deliver&orderId=o1&version=1" }),
        ]),
      }),
    );

    expect(response.status).toBe(200);
    expect(await response.json()).toMatchObject({
      postback: 1,
      recorded: 0,
      ignored: 0,
    });
    expect(await rowCounts()).toEqual({ events: 0, messages: 0, customers: 0 });
  });

  it("เพิกเฉย postback ที่มาจากกลุ่มหรือห้อง", async () => {
    const response = await webhook()(
      webhookRequest({
        channelSecret: CHANNEL_SECRET,
        payload: webhookPayload([postbackEvent({ sourceType: "group" })]),
      }),
    );

    expect(response.status).toBe(200);
    expect(await response.json()).toMatchObject({ postback: 0, ignored: 1 });
    expect(await rowCounts()).toEqual({ events: 0, messages: 0, customers: 0 });
  });

  it("เพิกเฉย postback จากผู้ส่งที่ยังไม่ผูก", async () => {
    const unlinked = createTestWebhook({
      channelSecret: CHANNEL_SECRET,
      store: createSupabaseMessageStore(client),
      loadDictionary: () => loadMatchDictionary(client),
      findLinkedStaff: async () => null,
    });

    const response = await unlinked(
      webhookRequest({
        channelSecret: CHANNEL_SECRET,
        payload: webhookPayload([postbackEvent()]),
      }),
    );

    expect(response.status).toBe(200);
    expect(await response.json()).toMatchObject({ postback: 0, ignored: 1 });
    expect(await rowCounts()).toEqual({ events: 0, messages: 0, customers: 0 });
  });
});

describe("route handler ที่ผูกกับ Next.js", () => {
  it("export POST ให้ LINE เรียกได้", async () => {
    const route = await import("@/app/api/line/webhook/route");
    expect(typeof route.POST).toBe("function");
  });

  it("รับข้อความได้เมื่อมี token สำหรับ reply และ pepper สำหรับผูกบัญชี", async () => {
    const route = await import("@/app/api/line/webhook/route");

    // route ใช้ findLinkedStaff จริง: ผู้ส่งต้องผูกกับบัญชี Staff ก่อน
    const sender = "Uroute00000000000000000000001";
    const { error: seedError } = await client.from("users").insert({
      email: "route-staff@example.test",
      display_name: "Staff ของ route",
      role: "staff",
      status: "active",
      line_user_id: sender,
      line_linked_at: new Date().toISOString(),
    });
    if (seedError) throw seedError;

    const response = await withLineEnv(
      { token: "test-channel-access-token", pepper: "test-link-code-pepper" },
      () =>
        route.POST(
          webhookRequest({
            channelSecret: CHANNEL_SECRET,
            payload: webhookPayload([textMessageEvent({ userId: sender })]),
          }),
        ),
    );

    expect(response.status).toBe(200);
    expect(await response.json()).toMatchObject({ recorded: 1 });
    expect(await rowCounts()).toEqual({ events: 1, messages: 1, customers: 0 });
  });

  it("ตอบ 500 แบบไม่ล้มทั้ง process เมื่อ env ของ LINE ขาด", async () => {
    const route = await import("@/app/api/line/webhook/route");

    const response = await withLineEnv(
      { token: null, pepper: "test-link-code-pepper" },
      () =>
        route.POST(
          webhookRequest({
            channelSecret: CHANNEL_SECRET,
            payload: webhookPayload([textMessageEvent()]),
          }),
        ),
    );

    expect(response.status).toBe(500);
  });
});
