import { createClient } from "@supabase/supabase-js";
import { NextRequest } from "next/server";
import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";

import { createSupabaseMessageStore } from "@/src/db/supabase-store";
import { createWebhookHandler } from "@/src/line/webhook-handler";
import { loadMatchDictionary } from "@/src/matching/dictionary";
import { todayInBangkok } from "@/src/reports/daily";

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
const SENDER = "Ushop0000000000000000000000009";
const BASE_TIME = 1_790_000_000_000;

const sql = createTestSql();
const client = createClient(
  process.env.SUPABASE_URL as string,
  process.env.SUPABASE_SERVICE_ROLE_KEY as string,
  { auth: { persistSession: false, autoRefreshToken: false } },
);

const store = createSupabaseMessageStore(client);

type SavedOrder = {
  id: string;
  version: number;
  status: string;
};

type DailyReportBody = {
  report: {
    date: string;
    timeZone: string;
    summary: {
      salesTotal: number;
      salesOrderCount: number;
      cancelledPaidTotal: number;
      cancelledPaidCount: number;
      draftCount: number;
      trashedCount: number;
      unpaidConfirmedCount: number;
      paidOtherDayCount: number;
      cancelledUnpaidCount: number;
    };
    sales: ReportOrderBody[];
    cancelled: ReportOrderBody[];
    other: ReportOrderBody[];
  };
};

type ReportOrderBody = {
  id: string;
  orderNumber: string;
  status: string;
  createdAt: string;
  paidAt: string | null;
  total: number;
  paymentStatus: string;
  paymentMethod: string | null;
  countsTowardSales: boolean;
  inTrash: boolean;
  items: {
    id: string;
    name: string;
    quantity: number;
    unitPrice: number | null;
    lineTotal: number | null;
  }[];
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

async function signedInUser(role: "staff" | "super_admin") {
  const account = await createAuthUser({});
  const { data, error } = await createAdminClient()
    .from("users")
    .insert({
      supabase_user_id: account.id,
      email: account.email,
      display_name: "ผู้ทดสอบรายงาน",
      role,
      status: "active",
    })
    .select("id")
    .single();

  if (error) throw error;

  const signed = await signIn(account);
  return { ...signed, appUserId: data.id as string };
}

async function createOrder(
  jar: CookieJar,
  body: unknown,
): Promise<Response> {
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

/** จำลองใบร่างจาก flow เก่าเพื่อคง coverage ของรายงาน */
async function makeDraft(orderId: string): Promise<void> {
  await sql`
    update public.orders
       set status = 'draft',
           confirmed_at = null
     where id = ${orderId}
  `;
}

async function recordPayment(
  jar: CookieJar,
  id: string,
  body: unknown,
): Promise<Response> {
  cookieState.store = jar;
  const { POST } = await import("@/app/api/orders/[id]/payment/route");

  return POST(
    new NextRequest(`http://localhost/api/orders/${id}/payment`, {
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

async function getReport(
  params: Record<string, string>,
  jar: CookieJar | null = null,
): Promise<Response> {
  cookieState.store = jar ?? new CookieJar();
  const { GET } = await import("@/app/api/reports/daily/route");
  const url = new URL("http://localhost/api/reports/daily");

  for (const [key, value] of Object.entries(params)) {
    url.searchParams.set(key, value);
  }

  return GET(new NextRequest(url));
}

async function getReportBody(
  params: Record<string, string>,
  jar: CookieJar,
): Promise<DailyReportBody["report"]> {
  const response = await getReport(params, jar);
  expect(response.status).toBe(200);

  return ((await response.json()) as DailyReportBody).report;
}

async function createPaidOrder(
  jar: CookieJar,
  options: {
    name?: string;
    unitPrice?: number;
    method?: "cash" | "transfer";
  } = {},
): Promise<SavedOrder> {
  const created = await createOrder(jar, {
    customerName: "ป้าแดง",
    items: [
      {
        name: options.name ?? "ชาไทยเย็น",
        quantity: 1,
        unitPrice: options.unitPrice ?? 5000,
      },
    ],
  });
  expect(created.status).toBe(201);

  // ระบบใหม่สร้าง Received ทันที ไม่มีขั้นยืนยัน (ADR-0010)
  const createdBody = (await created.json()) as { order: SavedOrder };

  const paid = await recordPayment(jar, createdBody.order.id, {
    version: createdBody.order.version,
    status: "paid",
    method: options.method ?? "cash",
  });
  expect(paid.status).toBe(200);

  return ((await paid.json()) as { order: SavedOrder }).order;
}

async function advanceToDelivered(
  jar: CookieJar,
  id: string,
  version: number,
): Promise<SavedOrder> {
  let currentVersion = version;
  let status = "received";

  for (const next of ["delivering", "delivered"]) {
    const response = await transition(jar, id, {
      version: currentVersion,
      status: next,
    });
    expect(response.status).toBe(200);

    const body = (await response.json()) as { order: SavedOrder };
    currentVersion = body.order.version;
    status = body.order.status;
  }

  return { id, version: currentVersion, status };
}

async function latestOrder(): Promise<{
  id: string;
  version: number;
  status: string;
}> {
  const [row] = await sql<{ id: string; version: number; status: string }[]>`
    select id, version, status
    from public.orders
    order by created_at desc, order_number desc
    limit 1
  `;
  return row;
}

async function orderItems(orderId: string) {
  return sql<
    {
      name: string;
      quantity: number;
      unit_price: number | null;
      line_total: number | null;
    }[]
  >`
    select name, quantity, unit_price, line_total
    from public.order_items
    where order_id = ${orderId}
    order by created_at
  `;
}

beforeEach(async () => {
  await resetData(sql);
});

afterAll(async () => {
  await deleteCreatedAuthUsers();
  await sql.end({ timeout: 5 });
});

describe("GET /api/reports/daily", () => {
  it("ตอบ 401 เมื่อยังไม่ได้ล็อกอิน", async () => {
    const response = await getReport({});
    expect(response.status).toBe(401);
    expect(await response.json()).toMatchObject({
      error: { code: "unauthenticated" },
    });
  });

  it("นับเฉพาะออเดอร์ที่ชำระแล้วและไม่ยกเลิก แยกใบร่าง ถังขยะ และใบยกเลิกออกชัดเจน", async () => {
    const staff = await signedInUser("staff");

    const paid = await createPaidOrder(staff.jar, { unitPrice: 5000 });
    const cancelled = await createPaidOrder(staff.jar, { unitPrice: 3000 });

    const cancelResponse = await transition(staff.jar, cancelled.id, {
      version: cancelled.version,
      status: "cancelled",
    });
    expect(cancelResponse.status).toBe(200);

    const draftResponse = await createOrder(staff.jar, {
      items: [{ name: "ชาเขียว", quantity: 1, unitPrice: 2500 }],
    });
    expect(draftResponse.status).toBe(201);
    const draft = (await draftResponse.json()) as { order: SavedOrder };
    await makeDraft(draft.order.id);

    const trashedResponse = await createOrder(staff.jar, {
      items: [{ name: "กาแฟ", quantity: 1, unitPrice: 2500 }],
    });
    expect(trashedResponse.status).toBe(201);
    const trashed = (await trashedResponse.json()) as { order: SavedOrder };
    await makeDraft(trashed.order.id);

    const deleteResponse = await deleteOrder(staff.jar, trashed.order.id, {
      version: trashed.order.version,
    });
    expect(deleteResponse.status).toBe(200);

    const report = await getReportBody({ date: todayInBangkok() }, staff.jar);

    expect(report.summary).toMatchObject({
      salesTotal: 5000,
      salesOrderCount: 1,
      cancelledPaidTotal: 3000,
      cancelledPaidCount: 1,
      draftCount: 1,
      trashedCount: 1,
    });

    expect(report.sales.map((order) => order.id)).toEqual([paid.id]);
    expect(report.sales[0]).toMatchObject({
      countsTowardSales: true,
      paymentStatus: "paid",
      paymentMethod: "cash",
      total: 5000,
    });

    expect(report.cancelled.map((order) => order.id)).toEqual([cancelled.id]);
    expect(report.cancelled[0]).toMatchObject({
      countsTowardSales: false,
      status: "cancelled",
      total: 3000,
    });

    const otherIds = report.other.map((order) => order.id).sort();
    expect(otherIds).toEqual([draft.order.id, trashed.order.id].sort());
    expect(
      report.other.every((order) => order.countsTowardSales === false),
    ).toBe(true);
    expect(
      report.other.find((order) => order.id === trashed.order.id)?.inTrash,
    ).toBe(true);
  });

  it("จัดกลุ่มตามวันของ paid_at ใน Asia/Bangkok ไม่ใช่วันที่สั่ง", async () => {
    const staff = await signedInUser("staff");
    const paid = await createPaidOrder(staff.jar, { unitPrice: 4200 });

    // สั่งวันจันทร์ 4 ธ.ค. 2026 เวลา 17:00 น. กรุงเทพฯ
    // ชำระวันอังคาร 5 ธ.ค. 2026 เวลา 00:30 น. กรุงเทพฯ (ยังเป็น 4 ธ.ค. ตาม UTC)
    await sql`
      update public.orders
      set created_at = '2026-12-04T10:00:00Z'
      where id = ${paid.id}
    `;
    await sql`
      update public.payment
      set paid_at = '2026-12-04T17:30:00Z'
      where order_id = ${paid.id}
    `;

    const monday = await getReportBody({ date: "2026-12-04" }, staff.jar);
    expect(monday.summary.salesTotal).toBe(0);
    expect(monday.summary.salesOrderCount).toBe(0);
    expect(monday.sales).toHaveLength(0);
    expect(monday.other.map((order) => order.id)).toEqual([paid.id]);
    expect(monday.summary.paidOtherDayCount).toBe(1);

    const tuesday = await getReportBody({ date: "2026-12-05" }, staff.jar);
    expect(tuesday.summary.salesTotal).toBe(4200);
    expect(tuesday.summary.salesOrderCount).toBe(1);
    expect(tuesday.sales.map((order) => order.id)).toEqual([paid.id]);
    expect(new Date(tuesday.sales[0].paidAt as string).toISOString()).toBe(
      "2026-12-04T17:30:00.000Z",
    );
    expect(new Date(tuesday.sales[0].createdAt).toISOString()).toBe(
      "2026-12-04T10:00:00.000Z",
    );
  });

  it("กรองตามสถานะได้โดยยอดรวมยังเป็นยอดของทั้งวัน", async () => {
    const staff = await signedInUser("staff");

    await createPaidOrder(staff.jar, { unitPrice: 5000 });
    const deliveredBeforePay = await createOrder(staff.jar, {
      items: [{ name: "ชาไทยเย็น", quantity: 1, unitPrice: 7000 }],
    });
    const deliveredCreated = (await deliveredBeforePay.json()) as {
      order: SavedOrder;
    };
    const delivered = await advanceToDelivered(
      staff.jar,
      deliveredCreated.order.id,
      deliveredCreated.order.version,
    );
    const deliveredPaid = await recordPayment(staff.jar, delivered.id, {
      version: delivered.version,
      status: "paid",
      method: "transfer",
    });
    expect(deliveredPaid.status).toBe(200);

    const all = await getReportBody({ date: todayInBangkok() }, staff.jar);
    expect(all.summary.salesTotal).toBe(12000);
    expect(all.sales).toHaveLength(2);

    const onlyDelivered = await getReportBody(
      { date: todayInBangkok(), status: "delivered" },
      staff.jar,
    );
    expect(onlyDelivered.sales.map((order) => order.id)).toEqual([
      delivered.id,
    ]);
    expect(onlyDelivered.summary.salesTotal).toBe(12000);
    expect(onlyDelivered.summary.salesOrderCount).toBe(2);
    expect(onlyDelivered.sales[0].paymentMethod).toBe("transfer");

    const onlyDraft = await getReportBody(
      { date: todayInBangkok(), status: "draft" },
      staff.jar,
    );
    expect(onlyDraft.sales).toHaveLength(0);
    expect(onlyDraft.cancelled).toHaveLength(0);
  });

  it("ตอบ 422 เมื่อวันที่หรือสถานะไม่ถูกต้อง", async () => {
    const staff = await signedInUser("staff");

    const badDate = await getReport({ date: "2026-02-30" }, staff.jar);
    expect(badDate.status).toBe(422);
    expect(await badDate.json()).toMatchObject({
      error: { code: "invalid_date" },
    });

    const badStatus = await getReport(
      { date: todayInBangkok(), status: "refunded" },
      staff.jar,
    );
    expect(badStatus.status).toBe(422);
    expect(await badStatus.json()).toMatchObject({
      error: { code: "invalid_status" },
    });

    // ไม่มี Preparing ในสัญญาของ API แล้ว (ticket 03)
    const preparingStatus = await getReport(
      { date: todayInBangkok(), status: "preparing" },
      staff.jar,
    );
    expect(preparingStatus.status).toBe(422);
    expect(await preparingStatus.json()).toMatchObject({
      error: { code: "invalid_status" },
    });
  });

  it("ใช้ชื่อ snapshot และราคาที่จับได้ ไม่เปลี่ยนตามการแก้เมนูภายหลัง", async () => {
    const staff = await signedInUser("staff");

    await sendText("สวัสดีครับ", "01HREPORT00000000000000001");
    const draft = await latestOrder();

    // ข้อความจับเมนูไม่ได้: fallback เกิดหลังหน้าต่าง 10 วินาทีปิด
    // อ้างนาฬิกาของฐานข้อมูลเพราะ container อาจคลาดจากเครื่อง host
    const [clock] = await sql<{ at: Date }[]>`
      select now() + interval '20 seconds' as at
    `;
    const finalized = await store.finalizeIntake({
      orderId: draft.id,
      at: clock.at,
    });
    expect(finalized).toMatchObject({ outcome: "ok", fallbackCreated: true });

    const paid = await recordPayment(staff.jar, draft.id, {
      version: draft.version,
      status: "paid",
      method: "cash",
    });
    expect(paid.status).toBe(200);

    const before = await orderItems(draft.id);
    expect(before).toHaveLength(1);
    // ข้อความไม่มีคำที่ตั้งราคา จึงได้รายการเดียวชื่อข้อความต้นฉบับ
    // และราคาเริ่มต้น = ราคาฐานต่ำสุดของเมนูที่เปิดขาย (3000 สตางค์)
    expect(before[0]).toMatchObject({
      name: "สวัสดีครับ",
      quantity: 1,
      unit_price: 3000,
      line_total: 3000,
    });

    // แก้เมนูแล้วคืนค่าเดิมใน finally เพื่อไม่ให้กระทบไฟล์เทสต์อื่น
    const originalMenus = await sql<
      { id: string; name: string; base_price: number }[]
    >`
      select id, name, base_price
      from public.menus
      order by id
    `;

    try {
      await sql`
        update public.menus
        set name = name || ' (แก้ชื่อ)',
            base_price = 99900
      `;

      const report = await getReportBody({ date: todayInBangkok() }, staff.jar);
      expect(report.summary.salesTotal).toBe(3000);
      expect(report.sales).toHaveLength(1);

      const item = report.sales[0].items[0];
      expect(item).toMatchObject({
        name: "สวัสดีครับ",
        quantity: 1,
        unitPrice: 3000,
        lineTotal: 3000,
      });
      expect(report.sales[0].total).toBe(3000);
    } finally {
      for (const menu of originalMenus) {
        await sql`
          update public.menus
          set name = ${menu.name},
              base_price = ${menu.base_price}
          where id = ${menu.id}
        `;
      }
    }
  });
});
