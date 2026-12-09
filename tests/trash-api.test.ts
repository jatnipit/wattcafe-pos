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

/** ถังขยะยังรับเฉพาะใบร่างจาก flow เก่า (ADR-0007, ticket 02) */
async function makeDraft(orderId: string): Promise<void> {
  await sql`
    update public.orders
       set status = 'draft',
           confirmed_at = null
     where id = ${orderId}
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
  it("ย้ายใบร่างเข้าถังขยะ ใบหายจากกระดานแต่อยู่ในถังขยะ", async () => {
    const signed = await signedInUser("staff");

    await sendText("โกโก้ปั่น 1 แก้ว", "01HTRASH000000000000000001");
    const order = await latestOrder();

    // ข้อความสร้าง Received ทันที จึงขึ้นกระดานก่อนถูกจำลองเป็นใบร่างเก่า
    expect(await listRecentOrders(client)).toHaveLength(1);

    await makeDraft(order.id);

    const response = await deleteOrder(signed.jar, order.id, {
      version: order.version,
    });

    expect(response.status).toBe(200);
    const body = (await response.json()) as {
      order: { deletedAt: string | null; version: number };
    };
    expect(body.order.deletedAt).not.toBeNull();
    expect(body.order.version).toBe(order.version + 1);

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
      itemCount: 1,
      total: 4000,
    });
  });

  it("ลบด้วย version เก่าได้ 409 และใบไม่ถูกย้าย", async () => {
    const signed = await signedInUser("staff");

    await sendText("ชาไทย 1 แก้ว", "01HTRASH000000000000000002");
    const order = await latestOrder();
    await makeDraft(order.id);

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

  it("ลบออเดอร์ที่ยืนยันแล้วไม่ได้ และบอกให้ใช้การยกเลิกแทน", async () => {
    const signed = await signedInUser("staff");

    await sendText("กาแฟ 1 แก้ว", "01HTRASH000000000000000003");
    const order = await latestOrder();

    // ข้อความสร้าง Received ทันที จึงลบไม่ได้โดยไม่ต้องยืนยันก่อน
    const response = await deleteOrder(signed.jar, order.id, {
      version: order.version,
    });

    expect(response.status).toBe(409);
    const body = (await response.json()) as {
      error: { code: string; message: string };
    };
    expect(body.error.code).toBe("not_draft");
    expect(body.error.message).toContain("ยกเลิก");

    const [row] = await sql<OrderRow[]>`
      select id, order_number, status, version, deleted_at
      from public.orders where id = ${order.id}
    `;
    expect(row.deleted_at).toBeNull();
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
  it("กู้คืนแล้วใบกลับมาบนกระดานพร้อมรายการและสถานะเดิม", async () => {
    const signed = await signedInUser("staff");

    await sendText("ชาเขียว 2 แก้ว", "01HTRASH000000000000000004");
    const order = await latestOrder();
    await makeDraft(order.id);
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
    expect(body.order.status).toBe("draft");

    // ใบร่างเก่าไม่ขึ้นกระดาน (ADR-0010) แต่ยังอยู่ในฐานข้อมูลพร้อมรายการเดิม
    const itemsAfter = await orderItems(order.id);
    expect(itemsAfter.map((item) => item.name)).toEqual(
      itemsBefore.map((item) => item.name),
    );
    expect(itemsAfter.map((item) => item.quantity)).toEqual(
      itemsBefore.map((item) => item.quantity),
    );

    expect(await listRecentOrders(client)).toHaveLength(0);
    expect(await listTrashedOrders(client)).toHaveLength(0);
  });

  it("กู้คืนใบที่ถูกล้างถาวรแล้วไม่ได้ และได้ 404", async () => {
    const signed = await signedInUser("staff");

    await sendText("นมสด 1 แก้ว", "01HTRASH000000000000000005");
    const order = await latestOrder();
    await makeDraft(order.id);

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
    await makeDraft(first.id);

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

  it("ลบตอน 23:59 แล้วยังกู้คืนได้ก่อนรอบล้างของวันรุ่งขึ้น", async () => {
    const signed = await signedInUser("staff");

    await sendText("อเมริกาโน่ 1 แก้ว", "01HTRASH000000000000000009");
    const order = await latestOrder();
    await makeDraft(order.id);

    await deleteOrder(signed.jar, order.id, { version: order.version });

    // จำลองว่าใบถูกลบตอน 23:59 ตามเวลาไทย
    await sql`
      update public.orders
         set deleted_at = '2026-12-05T23:59:00+07:00'::timestamptz
       where id = ${order.id}
    `;

    const lateNight = new Date("2026-12-05T23:59:00+07:00");
    const afterMidnight = new Date("2026-12-06T00:00:00+07:00");

    expect(isPurgeEligible(lateNight, lateNight)).toBe(false);
    expect(isPurgeEligible(lateNight, afterMidnight)).toBe(true);

    const response = await restoreOrder(signed.jar, order.id);
    expect(response.status).toBe(200);

    // ใบร่างเก่ายังไม่ขึ้นกระดาน แต่กู้คืนสำเร็จและไม่ถูกล้างก่อนรอบถัดไป
    const [restored] = await sql<OrderRow[]>`
      select id, order_number, status, version, deleted_at
      from public.orders where id = ${order.id}
    `;
    expect(restored.deleted_at).toBeNull();
    expect(restored.status).toBe("draft");
  });
});

describe("เวลาล้างถาวรของถังขยะ", () => {
  it("เริ่มมีสิทธิ์ถูกล้างในรอบของวันถัดไปตามเวลาไทย", () => {
    const deleted = new Date("2026-12-05T23:59:00+07:00");

    expect(purgeEligibleAt(deleted).toISOString()).toBe(
      "2026-12-05T17:00:00.000Z",
    );
    expect(startOfBangkokDay(deleted).toISOString()).toBe(
      "2026-12-04T17:00:00.000Z",
    );
    expect(formatPurgeEligibleAt(deleted)).toContain("6");
    expect(formatPurgeEligibleAt(deleted)).toContain("ธ.ค.");
  });
});
