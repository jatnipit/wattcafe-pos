import { createClient } from "@supabase/supabase-js";
import { NextRequest } from "next/server";
import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";

import { createSupabaseMessageStore } from "@/src/db/supabase-store";
import { createWebhookHandler } from "@/src/line/webhook-handler";
import { loadMatchDictionary } from "@/src/matching/dictionary";
import {
  getOrderForEdit,
  listMenuChoices,
  listRecentOrders,
} from "@/src/orders/queries";

import {
  CookieJar,
  createAdminClient,
  createAuthUser,
  deleteCreatedAuthUsers,
  signIn,
} from "./support/auth";
import { createTestSql, resetData } from "./support/db";
import { textMessageEvent, webhookPayload, webhookRequest } from "./support/fixtures";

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
const SENDER = "Ushop0000000000000000000000009";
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
  source: string;
  version: number;
  customer_name: string | null;
  note: string | null;
  confirmed_at: Date | null;
  created_at: Date;
};

type ItemRow = {
  id: string;
  order_id: string;
  message_id: string | null;
  menu_id: string | null;
  name: string;
  quantity: number;
  unit_price: number | null;
  line_total: number | null;
  options_snapshot: unknown;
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
    select id, order_number, status, source, version, customer_name, note,
           confirmed_at, created_at
    from public.orders
    order by created_at desc, order_number desc
    limit 1
  `;
  return row;
}

async function orderItems(orderId: string): Promise<ItemRow[]> {
  return sql<ItemRow[]>`
    select id, order_id, message_id, menu_id, name, quantity, unit_price,
           line_total, options_snapshot
    from public.order_items
    where order_id = ${orderId}
    order by created_at
  `;
}

async function firstMessageId(orderId: string): Promise<string> {
  const [row] = await sql<{ id: string }[]>`
    select id from public.messages where order_id = ${orderId} limit 1
  `;
  return row.id;
}

/**
 * จำลองใบร่างจาก flow เก่าเพื่อคง coverage ของ RPC ที่ยังเหลืออยู่
 * ระบบใหม่ไม่สร้างใบร่างจากข้อความแล้ว (ADR-0010)
 */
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
    display_name: "ผู้ทดสอบออเดอร์",
    role,
    status: "active",
  });

  if (error) throw error;
  return signIn(account);
}

async function createOrder(jar: CookieJar, body: unknown): Promise<Response> {
  cookieState.store = jar;
  const { POST } = await import("@/app/api/orders/route");

  return POST(
    new NextRequest("http://localhost/api/orders", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(body),
    }),
  );
}

async function patchOrder(
  jar: CookieJar,
  id: string,
  body: unknown,
): Promise<Response> {
  cookieState.store = jar;
  const { PATCH } = await import("@/app/api/orders/[id]/route");

  return PATCH(
    new NextRequest(`http://localhost/api/orders/${id}`, {
      method: "PATCH",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(body),
    }),
    { params: Promise.resolve({ id }) },
  );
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

beforeEach(async () => {
  await resetData(sql);
});

afterAll(async () => {
  await deleteCreatedAuthUsers();
  await sql.end({ timeout: 5 });
});

describe("POST /api/orders", () => {
  it("ตอบ 401 เมื่อยังไม่ได้ล็อกอิน", async () => {
    const response = await createOrder(new CookieJar(), { items: [] });

    expect(response.status).toBe(401);
    expect(await response.json()).toMatchObject({
      error: { code: "unauthenticated" },
    });
  });

  it("Staff สร้างออเดอร์เองโดยไม่มีข้อความจากลูกค้าได้ทันทีเป็น Received", async () => {
    const signed = await signedInUser("staff");

    const response = await createOrder(signed.jar, {
      customerName: "ป้าแดง",
      note: "ไม่หวาน",
      items: [
        {
          name: "ชาไทยเย็น",
          quantity: 2,
          unitPrice: 3000,
          options: [{ name: "เย็น" }],
        },
      ],
    });

    expect(response.status).toBe(201);

    const order = await latestOrder();
    expect(order).toMatchObject({
      status: "received",
      source: "manual",
      version: 1,
      customer_name: "ป้าแดง",
      note: "ไม่หวาน",
    });

    const items = await orderItems(order.id);
    expect(items).toHaveLength(1);
    expect(items[0]).toMatchObject({
      name: "ชาไทยเย็น",
      quantity: 2,
      unit_price: 3000,
      line_total: 6000,
      message_id: null,
    });
  });

  it("ปฏิเสธรายการที่จำนวนไม่ถูกต้องด้วย 422", async () => {
    const signed = await signedInUser("staff");

    const response = await createOrder(signed.jar, {
      items: [{ name: "ชาไทย", quantity: 0, unitPrice: 3000 }],
    });

    expect(response.status).toBe(422);
    expect(await response.json()).toMatchObject({
      error: { code: "invalid_order" },
    });
    expect(
      await sql`select count(*)::int as count from public.orders`,
    ).toEqual([{ count: 0 }]);
  });
});

describe("PATCH /api/orders/:id", () => {
  it("แก้รายการ ราคา ตัวเลือก และชื่อลูกค้าของใบ Received ได้", async () => {
    const signed = await signedInUser("staff");

    await sendText("โกโก้ปั่น 2 แก้ว", "01HORDERAPI0000000000000001");

    const order = await latestOrder();
    expect(order.status).toBe("received");
    const [original] = await orderItems(order.id);
    const [menuBefore] = await sql<{ base_price: number }[]>`
      select base_price from public.menus where name = 'โกโก้'
    `;

    const patch = await patchOrder(signed.jar, order.id, {
      version: order.version,
      customerName: "ป้าแดง",
      note: "ไม่หวาน",
      items: [
        {
          menuId: original.menu_id,
          messageId: original.message_id,
          name: original.name,
          quantity: 2,
          unitPrice: 4500,
          options: [{ name: "ปั่น" }],
        },
      ],
    });

    expect(patch.status).toBe(200);
    const patched = (await patch.json()) as {
      order: {
        version: number;
        status: string;
        customerName: string | null;
        note: string | null;
      };
    };
    expect(patched.order).toMatchObject({
      version: order.version + 1,
      status: "received",
      customerName: "ป้าแดง",
      note: "ไม่หวาน",
    });

    const items = await orderItems(order.id);
    expect(items).toHaveLength(1);
    expect(items[0]).toMatchObject({
      name: "โกโก้ปั่น",
      quantity: 2,
      unit_price: 4500,
      line_total: 9000,
      message_id: original.message_id,
    });
    expect(items[0].options_snapshot).toEqual([{ name: "ปั่น" }]);

    const [menuAfter] = await sql<{ base_price: number }[]>`
      select base_price from public.menus where name = 'โกโก้'
    `;
    expect(menuAfter.base_price).toBe(menuBefore.base_price);
  });

  it("ยอดรวมบนกระดานคำนวณจากรายการที่แก้บนใบ Received", async () => {
    const signed = await signedInUser("staff");

    await sendText("โกโก้ปั่น 1 แก้ว", "01HORDERAPI0000000000000002");

    const order = await latestOrder();
    const [original] = await orderItems(order.id);

    const patch = await patchOrder(signed.jar, order.id, {
      version: order.version,
      items: [
        {
          name: original.name,
          quantity: 3,
          unitPrice: 4700,
          messageId: original.message_id,
        },
      ],
    });
    expect(patch.status).toBe(200);

    const board = await listRecentOrders(client);
    expect(board).toHaveLength(1);
    expect(board[0].items[0].unitPrice).toBe(4700);
    expect(board[0].total).toBe(3 * 4700);
  });

  it("คนที่สองบันทึกด้วย version เก่าได้ 409 และข้อมูลของคนแรกไม่ถูกทับ", async () => {
    const signed = await signedInUser("staff");

    await sendText("ชาไทย 1 แก้ว", "01HORDERAPI0000000000000003");

    const order = await latestOrder();
    const [original] = await orderItems(order.id);

    const first = await patchOrder(signed.jar, order.id, {
      version: order.version,
      items: [
        {
          name: original.name,
          quantity: 1,
          unitPrice: 5000,
          messageId: original.message_id,
        },
      ],
    });
    expect(first.status).toBe(200);

    const second = await patchOrder(signed.jar, order.id, {
      version: order.version,
      items: [
        {
          name: original.name,
          quantity: 9,
          unitPrice: 9000,
          messageId: original.message_id,
        },
      ],
    });

    expect(second.status).toBe(409);
    expect(await second.json()).toMatchObject({
      error: { code: "version_conflict" },
    });

    const items = await orderItems(order.id);
    expect(items).toHaveLength(1);
    expect(items[0]).toMatchObject({ quantity: 1, unit_price: 5000 });
  });

  it("แก้ใบที่เริ่มส่งแล้วไม่ได้ และได้ 409 not_editable", async () => {
    const signed = await signedInUser("staff");

    await sendText("กาแฟ 1 แก้ว", "01HORDERAPI0000000000000004");

    const order = await latestOrder();
    await sql`
      update public.orders
         set status = 'delivering',
             version = version + 1
       where id = ${order.id}
    `;

    const patch = await patchOrder(signed.jar, order.id, {
      version: order.version + 1,
      items: [],
    });

    expect(patch.status).toBe(409);
    expect(await patch.json()).toMatchObject({
      error: { code: "not_editable" },
    });
  });

  it("ตอบ 404 เมื่อไม่พบออเดอร์", async () => {
    const signed = await signedInUser("staff");

    const response = await patchOrder(
      signed.jar,
      "00000000-0000-4000-8000-000000000000",
      { version: 1, items: [] },
    );

    expect(response.status).toBe(404);
  });
});

describe("POST /api/orders/:id/confirm", () => {
  it("ใบที่ไม่มีรายการได้หนึ่งรายการจากข้อความต้นฉบับ ราคาต่ำสุดที่เปิดขาย", async () => {
    const signed = await signedInUser("staff");

    await sendText("สวัสดีครับ", "01HORDERAPI0000000000000005");

    const order = await latestOrder();
    await makeDraft(order.id);
    expect(await orderItems(order.id)).toHaveLength(0);

    const messageId = await firstMessageId(order.id);

    const response = await confirmOrder(signed.jar, order.id, {
      version: order.version,
    });

    expect(response.status).toBe(200);

    const items = await orderItems(order.id);
    expect(items).toHaveLength(1);
    expect(items[0]).toMatchObject({
      name: "สวัสดีครับ",
      quantity: 1,
      unit_price: 3000,
      line_total: 3000,
      message_id: messageId,
    });
  });

  it("ชื่อรายการเริ่มต้นตัดที่ 60 ตัวอักษร", async () => {
    const signed = await signedInUser("staff");
    const body = "ขอบคุณมากครับ".repeat(10);

    await sendText(body, "01HORDERAPI0000000000000006");

    const order = await latestOrder();
    await makeDraft(order.id);
    await confirmOrder(signed.jar, order.id, { version: order.version });

    const [item] = await orderItems(order.id);
    expect(item.name).toBe(body.slice(0, 60));
    expect(item.name).toHaveLength(60);
  });

  it("ไม่มีเมนูที่เปิดขายอยู่เลย ใช้ราคาเริ่มต้น 25 บาท", async () => {
    const signed = await signedInUser("staff");
    await sql`update public.menus set is_available = false`;

    await sendText("สวัสดีครับ", "01HORDERAPI0000000000000007");

    const order = await latestOrder();
    await makeDraft(order.id);
    const response = await confirmOrder(signed.jar, order.id, {
      version: order.version,
    });

    expect(response.status).toBe(200);

    const [item] = await orderItems(order.id);
    expect(item.unit_price).toBe(2500);
  });

  it("รายการที่เว้นราคาว่างถูกเติมราคาเริ่มต้น และไม่เพิ่มรายการใหม่", async () => {
    const signed = await signedInUser("staff");

    await sendText("โกโก้ปั่น 1 แก้ว", "01HORDERAPI0000000000000008");

    const order = await latestOrder();
    await makeDraft(order.id);
    const [original] = await orderItems(order.id);

    const patch = await patchOrder(signed.jar, order.id, {
      version: order.version,
      items: [
        {
          name: "โกโก้ปั่น",
          quantity: 1,
          unitPrice: null,
          messageId: original.message_id,
        },
        {
          name: "ของฝาก",
          quantity: 2,
          unitPrice: null,
        },
      ],
    });
    const patched = (await patch.json()) as { order: { version: number } };

    const response = await confirmOrder(signed.jar, order.id, {
      version: patched.order.version,
    });
    expect(response.status).toBe(200);

    const items = await orderItems(order.id);
    expect(items).toHaveLength(2);
    expect(items.map((item) => item.unit_price)).toEqual([3000, 3000]);
    expect(items.map((item) => item.line_total)).toEqual([3000, 6000]);
  });

  it("ยืนยันซ้ำได้ 409 และไม่เปลี่ยนข้อมูล", async () => {
    const signed = await signedInUser("staff");

    await sendText("ชาเขียว 1 แก้ว", "01HORDERAPI0000000000000009");

    const order = await latestOrder();
    await makeDraft(order.id);
    const first = await confirmOrder(signed.jar, order.id, {
      version: order.version,
    });
    expect(first.status).toBe(200);

    const second = await confirmOrder(signed.jar, order.id, {
      version: order.version,
    });

    expect(second.status).toBe(409);
    expect(await second.json()).toMatchObject({
      error: { code: "not_draft" },
    });

    expect(await orderItems(order.id)).toHaveLength(1);
  });

  it("หน้าจอแก้ไขอ่านรายการ version ข้อความ และแคตตาล็อกได้", async () => {
    await sendText("โกโก้ปั่น 2 แก้ว", "01HORDERAPI0000000000000010");

    const order = await latestOrder();
    await makeDraft(order.id);
    const detail = await getOrderForEdit(client, order.id);

    expect(detail).not.toBeNull();
    expect(detail?.version).toBe(order.version);
    expect(detail?.status).toBe("draft");
    expect(detail?.items).toHaveLength(1);
    expect(detail?.items[0]).toMatchObject({
      name: "โกโก้ปั่น",
      quantity: 2,
      unitPrice: 4000,
      lineTotal: 8000,
      options: ["ปั่น"],
    });
    expect(detail?.messages.map((message) => message.body)).toEqual([
      "โกโก้ปั่น 2 แก้ว",
    ]);

    const menus = await listMenuChoices(client);
    expect(menus.map((menu) => menu.name)).toContain("โกโก้");
  });

  it("หน้าจอแก้ไขคืน null เมื่อไม่พบออเดอร์", async () => {
    const detail = await getOrderForEdit(
      client,
      "00000000-0000-4000-8000-000000000000",
    );
    expect(detail).toBeNull();
  });

  it("สร้างเองโดยไม่มีรายการได้ fallback ทันทีโดยไม่ต้องยืนยัน", async () => {
    const signed = await signedInUser("staff");

    const created = await createOrder(signed.jar, { items: [] });
    expect(created.status).toBe(201);

    const order = await latestOrder();
    expect(order.status).toBe("received");

    const [item] = await orderItems(order.id);
    expect(item.name).toBe(`ออเดอร์ ${order.order_number}`);
    expect(item.unit_price).toBe(3000);
  });
});
