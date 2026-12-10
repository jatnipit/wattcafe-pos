import { createClient } from "@supabase/supabase-js";
import { NextRequest } from "next/server";
import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";

import { createSupabaseMessageStore } from "@/src/db/supabase-store";
import { createWebhookHandler } from "@/src/line/webhook-handler";
import { loadMatchDictionary } from "@/src/matching/dictionary";
import {
  listRecentOrders,
  listTrashedOrders,
} from "@/src/orders/queries";
import {
  formatPurgeEligibleAt,
  isPurgeEligible,
  purgeEligibleAt,
  startOfBangkokDay,
} from "@/src/orders/retention";
import { getDailyReport, todayInBangkok } from "@/src/reports/daily";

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
const SENDER = "Ushop0000000000000000000000011";
const BASE_TIME = 1_790_000_000_000;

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
  deleted_at: Date | null;
};

type ItemRow = {
  id: string;
  name: string;
  quantity: number;
  unit_price: number | null;
};

function webhook() {
  return createWebhookHandler({
    channelSecret: CHANNEL_SECRET,
    store: createSupabaseMessageStore(client),
    loadDictionary: () => loadMatchDictionary(client),
  });
}

async function sendText(
  text: string,
  eventId: string,
  timestamp = BASE_TIME,
): Promise<void> {
  const event = textMessageEvent({
    webhookEventId: eventId,
    userId: SENDER,
    text,
    timestamp,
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
    select id, order_number, status, version, deleted_at
    from public.orders
    order by created_at desc, order_number desc
    limit 1
  `;
  return row;
}

async function orderItems(orderId: string): Promise<ItemRow[]> {
  return sql<ItemRow[]>`
    select id, name, quantity, unit_price
    from public.order_items
    where order_id = ${orderId}
    order by created_at
  `;
}

async function signedInUser(role: "staff" | "super_admin") {
  const account = await createAuthUser({});
  const { error } = await createAdminClient().from("users").insert({
    supabase_user_id: account.id,
    email: account.email,
    display_name: "ผู้ทดสอบถังขยะ",
    role,
    status: "active",
  });

  if (error) throw error;
  return signIn(account);
}

async function deleteOrder(
  jar: CookieJar,
  id: string,
  body: unknown,
): Promise<Response> {
  cookieState.store = jar;
  const { DELETE } = await import("@/app/api/orders/[id]/route");

  return DELETE(
    new NextRequest(`http://localhost/api/orders/${id}`, {
      method: "DELETE",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(body),
    }),
    { params: Promise.resolve({ id }) },
  );
}

async function restoreOrder(jar: CookieJar, id: string): Promise<Response> {
  cookieState.store = jar;
  const { POST } = await import("@/app/api/orders/[id]/restore/route");

  return POST(
    new NextRequest(`http://localhost/api/orders/${id}/restore`, {
      method: "POST",
    }),
    { params: Promise.resolve({ id }) },
  );
}

beforeEach(async () => {
  await resetData(sql);
});

afterAll(async () => {
  await deleteCreatedAuthUsers();
  await sql.end({ timeout: 5 });
});

describe("DELETE /api/orders/:id", () => {
  it("ย้ายใบ Received เข้าถังขยะ ใบหายจากกระดานแต่อยู่ในถังขยะ", async () => {
    const signed = await signedInUser("staff");

    await sendText("โกโก้ปั่น 1 แก้ว", "01HTRASH000000000000000001");
    const order = await latestOrder();
    expect(order.status).toBe("received");

    expect(await listRecentOrders(client)).toHaveLength(1);

    const response = await deleteOrder(signed.jar, order.id, {
      version: order.version,
    });

    expect(response.status).toBe(200);
    const body = (await response.json()) as {
      order: { deletedAt: string | null; version: number; status: string };
    };
    expect(body.order.deletedAt).not.toBeNull();
    expect(body.order.version).toBe(order.version + 1);
    expect(body.order.status).toBe("received");

    const deleted = await sql<OrderRow[]>`
      select id, order_number, status, version, deleted_at
      from public.orders where id = ${order.id}
    `;
    expect(deleted[0].deleted_at).not.toBeNull();

    expect(await listRecentOrders(client)).toHaveLength(0);
    const trash = await listTrashedOrders(client);
    expect(trash).toHaveLength(1);
    expect(trash[0]).toMatchObject({
      id: order.id,
      status: "received",
      itemCount: 1,
      total: 4000,
    });
  });

  it("ลบด้วย version เก่าได้ 409 และใบไม่ถูกย้าย", async () => {
    const signed = await signedInUser("staff");

    await sendText("ชาไทย 1 แก้ว", "01HTRASH000000000000000002");
    const order = await latestOrder();

    const response = await deleteOrder(signed.jar, order.id, {
      version: order.version + 1,
    });

    expect(response.status).toBe(409);
    expect(await response.json()).toMatchObject({
      error: { code: "version_conflict" },
    });

    const [row] = await sql<OrderRow[]>`
      select id, order_number, status, version, deleted_at
      from public.orders where id = ${order.id}
    `;
    expect(row.deleted_at).toBeNull();
  });

  it("ลบใบ Delivering/Delivered/Cancelled ไม่ได้ และบอกให้ใช้การยกเลิกแทน", async () => {
    const signed = await signedInUser("staff");

    const cases = [
      { status: "delivering", eventId: "01HTRASH000000000000000031" },
      { status: "delivered", eventId: "01HTRASH000000000000000032" },
      { status: "cancelled", eventId: "01HTRASH000000000000000033" },
    ] as const;

    for (const { status, eventId } of cases) {
      await sendText("กาแฟ 1 แก้ว", eventId);
      const order = await latestOrder();
      await sql`
        update public.orders
           set status = ${status}::public.order_status
         where id = ${order.id}
      `;

      const response = await deleteOrder(signed.jar, order.id, {
        version: order.version,
      });

      expect(response.status).toBe(409);
      const body = (await response.json()) as {
        error: { code: string; message: string };
      };
      expect(body.error.code).toBe("not_deletable");
      expect(body.error.message).toContain("ยกเลิก");

      const [row] = await sql<OrderRow[]>`
        select id, order_number, status, version, deleted_at
        from public.orders where id = ${order.id}
      `;
      expect(row.deleted_at).toBeNull();
    }
  });

  it("ตอบ 401 เมื่อยังไม่ได้ล็อกอิน", async () => {
    const response = await deleteOrder(
      new CookieJar(),
      "00000000-0000-4000-8000-000000000000",
      { version: 1 },
    );

    expect(response.status).toBe(401);
  });
});

describe("POST /api/orders/:id/restore", () => {
  it("กู้คืนใบ Received แล้วกลับมาบนกระดานพร้อมรายการและสถานะเดิม", async () => {
    const signed = await signedInUser("staff");

    await sendText("ชาเขียว 2 แก้ว", "01HTRASH000000000000000004");
    const order = await latestOrder();
    const itemsBefore = await orderItems(order.id);

    const deleted = await deleteOrder(signed.jar, order.id, {
      version: order.version,
    });
    expect(deleted.status).toBe(200);

    const response = await restoreOrder(signed.jar, order.id);

    expect(response.status).toBe(200);
    const body = (await response.json()) as {
      order: { deletedAt: string | null; status: string };
    };
    expect(body.order.deletedAt).toBeNull();
    expect(body.order.status).toBe("received");

    const itemsAfter = await orderItems(order.id);
    expect(itemsAfter.map((item) => item.name)).toEqual(
      itemsBefore.map((item) => item.name),
    );
    expect(itemsAfter.map((item) => item.quantity)).toEqual(
      itemsBefore.map((item) => item.quantity),
    );

    expect(await listRecentOrders(client)).toHaveLength(1);
    expect(await listTrashedOrders(client)).toHaveLength(0);
  });

  it("กู้คืนใบที่ถูกล้างถาวรแล้วไม่ได้ และได้ 404", async () => {
    const signed = await signedInUser("staff");

    await sendText("นมสด 1 แก้ว", "01HTRASH000000000000000005");
    const order = await latestOrder();

    await deleteOrder(signed.jar, order.id, { version: order.version });

    // จำลองการล้างถาวรของ ticket 12
    await sql`delete from public.orders where id = ${order.id}`;

    const response = await restoreOrder(signed.jar, order.id);
    expect(response.status).toBe(404);
    expect(await response.json()).toMatchObject({
      error: { code: "not_found" },
    });
  });

  it("กู้คืนใบที่ไม่ได้อยู่ในถังขยะได้ 409", async () => {
    const signed = await signedInUser("staff");

    await sendText("มัทฉะ 1 แก้ว", "01HTRASH000000000000000006");
    const order = await latestOrder();

    const response = await restoreOrder(signed.jar, order.id);

    expect(response.status).toBe(409);
    expect(await response.json()).toMatchObject({
      error: { code: "not_deleted" },
    });
  });

  it("กู้คืนใบที่เริ่มส่งหรือจบแล้วไม่ได้ แม้จะถูกทำเครื่องหมายลบในฐานข้อมูล", async () => {
    const signed = await signedInUser("staff");

    const cases = [
      { status: "delivering", eventId: "01HTRASH000000000000000061" },
      { status: "delivered", eventId: "01HTRASH000000000000000062" },
      { status: "cancelled", eventId: "01HTRASH000000000000000063" },
    ] as const;

    for (const { status, eventId } of cases) {
      await sendText("ลาเต้ 1 แก้ว", eventId);
      const order = await latestOrder();
      await sql`
        update public.orders
           set status = ${status}::public.order_status,
               deleted_at = now()
         where id = ${order.id}
      `;

      const response = await restoreOrder(signed.jar, order.id);

      expect(response.status).toBe(409);
      expect(await response.json()).toMatchObject({
        error: { code: "not_restorable" },
      });
    }
  });

  it("ตอบ 401 เมื่อยังไม่ได้ล็อกอิน", async () => {
    const response = await restoreOrder(
      new CookieJar(),
      "00000000-0000-4000-8000-000000000000",
    );

    expect(response.status).toBe(401);
  });
});

describe("ถังขยะกับข้อความใหม่และยอดขาย", () => {
  it("ใบในถังขยะไม่ถูกนับยอดขายและไม่ถูกรวมกับข้อความใหม่", async () => {
    const signed = await signedInUser("staff");

    await sendText("โกโก้ปั่น 1 แก้ว", "01HTRASH000000000000000007");
    const first = await latestOrder();

    await deleteOrder(signed.jar, first.id, { version: first.version });

    // ข้อความใหม่ของผู้ส่งคนเดิมภายใน 10 วินาที ต้องไม่ถูกต่อเข้าใบที่อยู่ในถังขยะ
    await sendText(
      "ชาไทย 1 แก้ว",
      "01HTRASH000000000000000008",
      BASE_TIME + 5_000,
    );

    const orders = await sql<OrderRow[]>`
      select id, order_number, status, version, deleted_at
      from public.orders
      order by created_at
    `;
    expect(orders).toHaveLength(2);

    const second = orders.find((row) => row.id !== first.id);
    expect(second?.deleted_at).toBeNull();

    const board = await listRecentOrders(client);
    expect(board).toHaveLength(1);
    expect(board[0].id).toBe(second?.id);
    expect(board[0].total).toBe(3000);

    const trash = await listTrashedOrders(client);
    expect(trash).toHaveLength(1);
    expect(trash[0].id).toBe(first.id);
  });

  it("ถังขยะว่างเปล่าเมื่อไม่มีอะไร", async () => {
    expect(await listTrashedOrders(client)).toEqual([]);
  });

  it("ใบที่ลบแล้วไม่โผล่บนกระดานหรือในรายงาน แม้จะชำระเงินแล้ว", async () => {
    const signed = await signedInUser("staff");

    await sendText("อเมริกาโน่ 1 แก้ว", "01HTRASH000000000000000010");
    const order = await latestOrder();

    await sql`
      insert into public.payment (order_id, status, method, paid_at)
      values (
        ${order.id},
        'paid'::public.payment_status,
        'cash'::public.payment_method,
        now()
      )
    `;

    await deleteOrder(signed.jar, order.id, { version: order.version });

    expect(await listRecentOrders(client)).toHaveLength(0);

    const report = await getDailyReport(client, { date: todayInBangkok() });
    expect(report.sales).toHaveLength(0);
    expect(report.summary.salesTotal).toBe(0);
    expect(report.summary.trashedCount).toBe(1);
  });

  it("ลบแล้วยังกู้คืนได้ก่อนครบ 45 วัน", async () => {
    const signed = await signedInUser("staff");

    await sendText("อเมริกาโน่ 1 แก้ว", "01HTRASH000000000000000009");
    const order = await latestOrder();

    await deleteOrder(signed.jar, order.id, { version: order.version });

    // จำลองว่าใกล้ครบกำหนดล้างแต่ยังไม่ถึง 45 วัน
    await sql`
      update public.orders
         set deleted_at = now() - interval '44 days'
       where id = ${order.id}
    `;

    const response = await restoreOrder(signed.jar, order.id);
    expect(response.status).toBe(200);

    const [restored] = await sql<OrderRow[]>`
      select id, order_number, status, version, deleted_at
      from public.orders where id = ${order.id}
    `;
    expect(restored.deleted_at).toBeNull();
    expect(restored.status).toBe("received");
  });
});

describe("เวลาล้างถาวรของถังขยะ", () => {
  it("เริ่มมีสิทธิ์ถูกล้างเมื่อครบ 45 วัน", () => {
    const deleted = new Date("2026-12-05T23:59:00+07:00");
    const fortyFourDays = new Date(deleted.getTime() + 44 * 24 * 60 * 60 * 1000);
    const fortyFiveDays = new Date(deleted.getTime() + 45 * 24 * 60 * 60 * 1000);

    expect(purgeEligibleAt(deleted).toISOString()).toBe(
      "2027-01-19T16:59:00.000Z",
    );
    expect(startOfBangkokDay(deleted).toISOString()).toBe(
      "2026-12-04T17:00:00.000Z",
    );
    expect(isPurgeEligible(deleted, fortyFourDays)).toBe(false);
    expect(isPurgeEligible(deleted, fortyFiveDays)).toBe(true);
    expect(formatPurgeEligibleAt(deleted)).toContain("19");
    expect(formatPurgeEligibleAt(deleted)).toContain("ม.ค.");
  });
});
