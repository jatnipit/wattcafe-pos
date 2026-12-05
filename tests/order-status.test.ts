import { createClient } from "@supabase/supabase-js";
import { NextRequest } from "next/server";
import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";

import { createSupabaseMessageStore } from "@/src/db/supabase-store";
import { createWebhookHandler } from "@/src/line/webhook-handler";
import { loadMatchDictionary } from "@/src/matching/dictionary";
import { getOrderForEdit, listRecentOrders } from "@/src/orders/queries";

import {
  CookieJar,
  createAdminClient,
  createAuthUser,
  deleteCreatedAuthUsers,
  signIn,
} from "./support/auth";
import { createTestSql, resetData } from "./support/db";
import {
  textMessageEvent,
  webhookPayload,
  webhookRequest,
} from "./support/fixtures";

type MockCookieStore = {
  getAll(): { name: string; value: string }[];
  set(name: string, value: string, options?: unknown): void;
};

const cookieState = vi.hoisted(() => ({
  store: null as unknown as MockCookieStore,
}));

vi.mock("next/headers", () => ({
  cookies: async () => cookieState.store,
}));

const CHANNEL_SECRET = "test-channel-secret";
const SENDER = "Ushop0000000000000000000000021";
const BASE_TIME = 1_790_100_000_000;

const sql = createTestSql();
const client = createClient(
  process.env.SUPABASE_URL as string,
  process.env.SUPABASE_SERVICE_ROLE_KEY as string,
  { auth: { persistSession: false, autoRefreshToken: false } },
);

type OrderRow = {
  id: string;
  order_number: string;
  status: string;
  version: number;
  confirmed_at: Date | null;
  delivered_at: Date | null;
  cancelled_at: Date | null;
  cancelled_reason: string | null;
};

type HistoryRow = {
  from_status: string;
  to_status: string;
  changed_by: string | null;
  reason: string | null;
  changed_at: Date;
};

function webhook() {
  return createWebhookHandler({
    channelSecret: CHANNEL_SECRET,
    store: createSupabaseMessageStore(client),
    loadDictionary: () => loadMatchDictionary(client),
  });
}

async function sendText(text: string, eventId: string): Promise<void> {
  const event = textMessageEvent({
    webhookEventId: eventId,
    userId: SENDER,
    text,
    timestamp: BASE_TIME,
  });

  const response = await webhook()(
    webhookRequest({
      channelSecret: CHANNEL_SECRET,
      payload: webhookPayload([event]),
    }),
  );

  expect(response.status).toBe(200);
}

async function latestOrder(): Promise<OrderRow> {
  const [row] = await sql<OrderRow[]>`
    select id, order_number, status, version, confirmed_at, delivered_at,
           cancelled_at, cancelled_reason
    from public.orders
    order by created_at desc, order_number desc
    limit 1
  `;
  return row;
}

async function orderHistory(orderId: string): Promise<HistoryRow[]> {
  return sql<HistoryRow[]>`
    select from_status, to_status, changed_by, reason, changed_at
    from public.order_status_history
    where order_id = ${orderId}
    order by changed_at, id
  `;
}

async function signedInUser(role: "staff" | "super_admin") {
  const account = await createAuthUser({});
  const { data, error } = await createAdminClient()
    .from("users")
    .insert({
      supabase_user_id: account.id,
      email: account.email,
      display_name: "ผู้ทดสอบสถานะ",
      role,
      status: "active",
    })
    .select("id")
    .single();

  if (error) throw error;

  const signed = await signIn(account);
  return { ...signed, appUserId: data.id as string };
}

async function confirmOrder(
  jar: CookieJar,
  id: string,
  body: unknown,
): Promise<Response> {
  cookieState.store = jar;
  const { POST } = await import("@/app/api/orders/[id]/confirm/route");

  return POST(
    new NextRequest(`http://localhost/api/orders/${id}/confirm`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(body),
    }),
    { params: Promise.resolve({ id }) },
  );
}

async function transition(
  jar: CookieJar,
  id: string,
  body: unknown,
): Promise<Response> {
  cookieState.store = jar;
  const { POST } = await import("@/app/api/orders/[id]/transition/route");

  return POST(
    new NextRequest(`http://localhost/api/orders/${id}/transition`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(body),
    }),
    { params: Promise.resolve({ id }) },
  );
}

async function confirmedOrder(jar: CookieJar, eventId: string) {
  await sendText("โกโก้ปั่น 1 แก้ว", eventId);
  const draft = await latestOrder();
  const response = await confirmOrder(jar, draft.id, {
    version: draft.version,
  });
  expect(response.status).toBe(200);
  return (await response.json()) as {
    order: { id: string; version: number; status: string };
  };
}

beforeEach(async () => {
  await resetData(sql);
});

afterAll(async () => {
  await deleteCreatedAuthUsers();
  await sql.end({ timeout: 5 });
});

describe("เดินสถานะออเดอร์", () => {
  it("Received → Preparing → Delivering → Delivered ทำงานตามลำดับและเก็บประวัติครบ", async () => {
    const staff = await signedInUser("staff");
    const confirmed = await confirmedOrder(staff.jar, "01HSTATUS00000000000000001");

    const preparing = await transition(staff.jar, confirmed.order.id, {
      version: confirmed.order.version,
      status: "preparing",
    });
    expect(preparing.status).toBe(200);
    const preparingBody = (await preparing.json()) as {
      order: { version: number; status: string };
    };
    expect(preparingBody.order.status).toBe("preparing");

    const delivering = await transition(staff.jar, confirmed.order.id, {
      version: preparingBody.order.version,
      status: "delivering",
    });
    expect(delivering.status).toBe(200);
    const deliveringBody = (await delivering.json()) as {
      order: { version: number; status: string };
    };
    expect(deliveringBody.order.status).toBe("delivering");

    const delivered = await transition(staff.jar, confirmed.order.id, {
      version: deliveringBody.order.version,
      status: "delivered",
    });
    expect(delivered.status).toBe(200);
    const deliveredBody = (await delivered.json()) as {
      order: { version: number; status: string; deliveredAt: string | null };
    };
    expect(deliveredBody.order.status).toBe("delivered");
    expect(deliveredBody.order.deliveredAt).not.toBeNull();

    const stored = await latestOrder();
    expect(stored.status).toBe("delivered");
    expect(stored.delivered_at).not.toBeNull();

    const history = await orderHistory(confirmed.order.id);
    expect(history.map((row) => `${row.from_status}->${row.to_status}`)).toEqual([
      "draft->received",
      "received->preparing",
      "preparing->delivering",
      "delivering->delivered",
    ]);
    expect(history.every((row) => row.changed_by === staff.appUserId)).toBe(true);
    expect(history.every((row) => row.changed_at !== null)).toBe(true);

    const detail = await getOrderForEdit(client, confirmed.order.id);
    expect(detail?.history).toHaveLength(4);
    expect(detail?.history[0]).toMatchObject({
      fromStatus: "draft",
      toStatus: "received",
      changedBy: staff.appUserId,
      changedByName: "ผู้ทดสอบสถานะ",
    });
  });

  it("ข้ามหรือย้อนสถานะได้ 409 และ version ไม่ขยับ", async () => {
    const staff = await signedInUser("staff");
    const confirmed = await confirmedOrder(staff.jar, "01HSTATUS00000000000000002");
    const orderId = confirmed.order.id;

    const skip = await transition(staff.jar, orderId, {
      version: confirmed.order.version,
      status: "delivering",
    });
    expect(skip.status).toBe(409);
    expect(await skip.json()).toMatchObject({
      error: { code: "invalid_transition" },
    });

    const repeat = await transition(staff.jar, orderId, {
      version: confirmed.order.version,
      status: "received",
    });
    expect(repeat.status).toBe(409);

    const preparing = await transition(staff.jar, orderId, {
      version: confirmed.order.version,
      status: "preparing",
    });
    expect(preparing.status).toBe(200);
    const preparingBody = (await preparing.json()) as {
      order: { version: number };
    };

    const back = await transition(staff.jar, orderId, {
      version: preparingBody.order.version,
      status: "received",
    });
    expect(back.status).toBe(409);

    const skipToDelivered = await transition(staff.jar, orderId, {
      version: preparingBody.order.version,
      status: "delivered",
    });
    expect(skipToDelivered.status).toBe(409);

    const stored = await latestOrder();
    expect(stored.status).toBe("preparing");
    expect(stored.version).toBe(preparingBody.order.version);
    expect(await orderHistory(orderId)).toHaveLength(2);
  });

  it("สถานะปลายทางที่ไม่รู้จักได้ 422 และไม่เขียนประวัติ", async () => {
    const staff = await signedInUser("staff");
    const confirmed = await confirmedOrder(staff.jar, "01HSTATUS00000000000000003");

    const response = await transition(staff.jar, confirmed.order.id, {
      version: confirmed.order.version,
      status: "expired",
    });

    expect(response.status).toBe(422);
    expect(await orderHistory(confirmed.order.id)).toHaveLength(1);
  });

  it("ใบร่างเดินสถานะผ่าน transition ไม่ได้", async () => {
    const staff = await signedInUser("staff");
    await sendText("ชาไทย 1 แก้ว", "01HSTATUS00000000000000004");
    const draft = await latestOrder();

    const response = await transition(staff.jar, draft.id, {
      version: draft.version,
      status: "preparing",
    });

    expect(response.status).toBe(409);
    expect(await response.json()).toMatchObject({
      error: { code: "invalid_transition" },
    });

    const board = await listRecentOrders(client);
    expect(board.map((order) => order.id)).toContain(draft.id);
  });

  it("คนที่ใช้ version เก่าได้ 409 และสถานะของคนแรกไม่ถูกทับ", async () => {
    const staff = await signedInUser("staff");
    const confirmed = await confirmedOrder(staff.jar, "01HSTATUS00000000000000005");

    const first = await transition(staff.jar, confirmed.order.id, {
      version: confirmed.order.version,
      status: "preparing",
    });
    expect(first.status).toBe(200);

    const stale = await transition(staff.jar, confirmed.order.id, {
      version: confirmed.order.version,
      status: "delivering",
    });

    expect(stale.status).toBe(409);
    expect(await stale.json()).toMatchObject({
      error: { code: "version_conflict" },
    });

    const stored = await latestOrder();
    expect(stored.status).toBe("preparing");
    expect(await orderHistory(confirmed.order.id)).toHaveLength(2);
  });
});

describe("ยกเลิกออเดอร์ตามบทบาท", () => {
  it("Staff ยกเลิกได้ถึง Preparing", async () => {
    const staff = await signedInUser("staff");

    const atReceived = await confirmedOrder(
      staff.jar,
      "01HSTATUS00000000000000006",
    );
    const cancelReceived = await transition(staff.jar, atReceived.order.id, {
      version: atReceived.order.version,
      status: "cancelled",
      reason: "ลูกค้าเปลี่ยนใจ",
    });
    expect(cancelReceived.status).toBe(200);
    const receivedBody = (await cancelReceived.json()) as {
      order: { status: string; cancelledAt: string | null; cancelledReason: string | null };
    };
    expect(receivedBody.order.status).toBe("cancelled");
    expect(receivedBody.order.cancelledAt).not.toBeNull();
    expect(receivedBody.order.cancelledReason).toBe("ลูกค้าเปลี่ยนใจ");

    const atPreparing = await confirmedOrder(
      staff.jar,
      "01HSTATUS00000000000000007",
    );
    const preparing = await transition(staff.jar, atPreparing.order.id, {
      version: atPreparing.order.version,
      status: "preparing",
    });
    const preparingBody = (await preparing.json()) as {
      order: { version: number };
    };

    const cancelPreparing = await transition(staff.jar, atPreparing.order.id, {
      version: preparingBody.order.version,
      status: "cancelled",
    });
    expect(cancelPreparing.status).toBe(200);
  });

  it("Staff ยกเลิกที่ Delivering ไม่ได้ และได้ 403", async () => {
    const staff = await signedInUser("staff");
    const confirmed = await confirmedOrder(staff.jar, "01HSTATUS00000000000000008");

    const preparing = await transition(staff.jar, confirmed.order.id, {
      version: confirmed.order.version,
      status: "preparing",
    });
    const preparingBody = (await preparing.json()) as {
      order: { version: number };
    };

    const delivering = await transition(staff.jar, confirmed.order.id, {
      version: preparingBody.order.version,
      status: "delivering",
    });
    const deliveringBody = (await delivering.json()) as {
      order: { version: number };
    };

    const cancel = await transition(staff.jar, confirmed.order.id, {
      version: deliveringBody.order.version,
      status: "cancelled",
      reason: "ส่งไม่ได้",
    });

    expect(cancel.status).toBe(403);
    expect(await cancel.json()).toMatchObject({
      error: { code: "forbidden" },
    });

    const stored = await latestOrder();
    expect(stored.status).toBe("delivering");
  });

  it("Super Admin ยกเลิกที่ Delivering ต้องมีเหตุผล และยกเลิกได้เมื่อมีเหตุผล", async () => {
    const staff = await signedInUser("staff");
    const admin = await signedInUser("super_admin");
    const confirmed = await confirmedOrder(staff.jar, "01HSTATUS00000000000000009");

    const preparing = await transition(staff.jar, confirmed.order.id, {
      version: confirmed.order.version,
      status: "preparing",
    });
    const preparingBody = (await preparing.json()) as {
      order: { version: number };
    };

    const delivering = await transition(staff.jar, confirmed.order.id, {
      version: preparingBody.order.version,
      status: "delivering",
    });
    const deliveringBody = (await delivering.json()) as {
      order: { version: number };
    };

    const noReason = await transition(admin.jar, confirmed.order.id, {
      version: deliveringBody.order.version,
      status: "cancelled",
    });
    expect(noReason.status).toBe(422);
    expect(await noReason.json()).toMatchObject({
      error: { code: "reason_required" },
    });

    const storedAfterFailure = await latestOrder();
    expect(storedAfterFailure.status).toBe("delivering");
    expect(await orderHistory(confirmed.order.id)).toHaveLength(3);

    const cancel = await transition(admin.jar, confirmed.order.id, {
      version: deliveringBody.order.version,
      status: "cancelled",
      reason: "ลูกค้าไม่รับสาย",
    });
    expect(cancel.status).toBe(200);
    const cancelled = (await cancel.json()) as {
      order: { status: string; cancelledReason: string | null };
    };
    expect(cancelled.order.status).toBe("cancelled");
    expect(cancelled.order.cancelledReason).toBe("ลูกค้าไม่รับสาย");

    const history = await orderHistory(confirmed.order.id);
    expect(history).toHaveLength(4);
    expect(history[3]).toMatchObject({
      from_status: "delivering",
      to_status: "cancelled",
      changed_by: admin.appUserId,
      reason: "ลูกค้าไม่รับสาย",
    });
  });
});

describe("สถานะสุดท้าย", () => {
  it("Delivered เปลี่ยนสถานะต่อไม่ได้", async () => {
    const staff = await signedInUser("staff");
    const confirmed = await confirmedOrder(staff.jar, "01HSTATUS00000000000000010");

    let version = confirmed.order.version;
    for (const status of ["preparing", "delivering", "delivered"] as const) {
      const response = await transition(staff.jar, confirmed.order.id, {
        version,
        status,
      });
      expect(response.status).toBe(200);
      version = ((await response.json()) as { order: { version: number } }).order
        .version;
    }

    for (const status of ["preparing", "cancelled"] as const) {
      const response = await transition(staff.jar, confirmed.order.id, {
        version,
        status,
      });
      expect(response.status).toBe(409);
      expect(await response.json()).toMatchObject({
        error: { code: "invalid_transition" },
      });
    }

    expect(await orderHistory(confirmed.order.id)).toHaveLength(4);
  });

  it("Cancelled เปลี่ยนสถานะต่อไม่ได้", async () => {
    const staff = await signedInUser("staff");
    const confirmed = await confirmedOrder(staff.jar, "01HSTATUS00000000000000011");

    const cancel = await transition(staff.jar, confirmed.order.id, {
      version: confirmed.order.version,
      status: "cancelled",
    });
    expect(cancel.status).toBe(200);
    const cancelled = (await cancel.json()) as { order: { version: number } };

    const attempt = await transition(staff.jar, confirmed.order.id, {
      version: cancelled.order.version,
      status: "preparing",
    });

    expect(attempt.status).toBe(409);
    expect(await orderHistory(confirmed.order.id)).toHaveLength(2);
  });

  it("ตอบ 401 เมื่อยังไม่ได้ล็อกอิน", async () => {
    const response = await transition(
      new CookieJar(),
      "00000000-0000-4000-8000-000000000000",
      { version: 1, status: "preparing" },
    );

    expect(response.status).toBe(401);
  });
});

describe("กระดานเรียลไทม์", () => {
  it("ได้ event สถานะใหม่ภายใน 5 วินาทีเมื่อผู้ใช้ล็อกอิน", async () => {
    const staff = await signedInUser("staff");
    const confirmed = await confirmedOrder(staff.jar, "01HSTATUS00000000000000012");

    // หลัง supabase db reset ซึ่งรีสตาร์ต realtime container
    // channel จะแจ้ง SUBSCRIBED ก่อนที่ replication จะเชื่อมฐานข้อมูลเสร็จ
    // (ใช้เวลาได้ถึง ~40 วินาที) event ที่เกิดก่อนหน้านั้นจะหายไป
    // จึงยิง update ที่ไม่กระทบข้อมูลธุรกิจซ้ำ ๆ จนกว่า pipeline จะส่ง event ได้จริง
    let onEvent: (() => void) | undefined;

    const channel = staff.client
      .channel(`order-status-${confirmed.order.id}`)
      .on(
        "postgres_changes",
        {
          event: "UPDATE",
          schema: "public",
          table: "orders",
          filter: `id=eq.${confirmed.order.id}`,
        },
        () => onEvent?.(),
      );

    const subscribed = new Promise<void>((resolve, reject) => {
      channel.subscribe((status) => {
        if (status === "SUBSCRIBED") resolve();
        if (status === "CHANNEL_ERROR" || status === "TIMED_OUT") {
          reject(new Error(`realtime: ${status}`));
        }
      });
    });

    function nextEvent(timeoutMs: number): Promise<void> {
      return new Promise<void>((resolve, reject) => {
        const timeout = setTimeout(
          () => reject(new Error("ไม่ได้รับ event ตามเวลาที่กำหนด")),
          timeoutMs,
        );
        onEvent = () => {
          clearTimeout(timeout);
          onEvent = undefined;
          resolve();
        };
      });
    }

    try {
      await subscribed;

      const readyDeadline = Date.now() + 90_000;
      let live = false;

      while (!live && Date.now() < readyDeadline) {
        const primed = nextEvent(3_000);
        const { error: primeError } = await client
          .from("orders")
          .update({ updated_at: new Date().toISOString() })
          .eq("id", confirmed.order.id);
        if (primeError) throw primeError;

        try {
          await primed;
          live = true;
        } catch {
          // realtime ยังไม่เชื่อมฐานข้อมูล ลองใหม่
        }
      }

      expect(live).toBe(true);

      const received = nextEvent(5_000);
      const response = await transition(staff.jar, confirmed.order.id, {
        version: confirmed.order.version,
        status: "preparing",
      });
      expect(response.status).toBe(200);

      await received;
    } finally {
      await staff.client.removeChannel(channel);
    }
  }, 120_000);
});
