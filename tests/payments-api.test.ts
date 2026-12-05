import { createClient } from "@supabase/supabase-js";
import { NextRequest } from "next/server";
import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";

import { getOrderForEdit } from "@/src/orders/queries";

import {
  CookieJar,
  createAdminClient,
  createAuthUser,
  deleteCreatedAuthUsers,
  signIn,
} from "./support/auth";
import { createTestSql, resetData } from "./support/db";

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

const sql = createTestSql();
const client = createClient(
  process.env.SUPABASE_URL as string,
  process.env.SUPABASE_SERVICE_ROLE_KEY as string,
  { auth: { persistSession: false, autoRefreshToken: false } },
);

type OrderRow = {
  id: string;
  version: number;
  status: string;
};

type PaymentRow = {
  order_id: string;
  status: string;
  method: string | null;
  paid_at: Date | null;
  amount_received: number | null;
  transfer_reference: string | null;
  updated_by: string | null;
};

type PaymentHistoryRow = {
  from_status: string;
  to_status: string;
  method: string | null;
  paid_at: Date | null;
  amount_received: number | null;
  transfer_reference: string | null;
  changed_by: string | null;
  changed_at: Date;
};

async function signedInUser(role: "staff" | "super_admin") {
  const account = await createAuthUser({});
  const { data, error } = await createAdminClient()
    .from("users")
    .insert({
      supabase_user_id: account.id,
      email: account.email,
      display_name: "ผู้ทดสอบการชำระเงิน",
      role,
      status: "active",
    })
    .select("id")
    .single();

  if (error) throw error;

  const signed = await signIn(account);
  return { ...signed, appUserId: data.id as string };
}

async function getOrder(orderId: string): Promise<OrderRow> {
  const [row] = await sql<OrderRow[]>`
    select id, version, status
    from public.orders
    where id = ${orderId}
  `;
  return row;
}

async function getPayment(orderId: string): Promise<PaymentRow | null> {
  const [row] = await sql<PaymentRow[]>`
    select order_id, status, method, paid_at, amount_received,
           transfer_reference, updated_by
    from public.payment
    where order_id = ${orderId}
  `;
  return row ?? null;
}

async function getPaymentHistory(
  orderId: string,
): Promise<PaymentHistoryRow[]> {
  return sql<PaymentHistoryRow[]>`
    select from_status, to_status, method, paid_at, amount_received,
           transfer_reference, changed_by, changed_at
    from public.payment_history
    where order_id = ${orderId}
    order by changed_at, id
  `;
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

async function confirmedOrder(jar: CookieJar) {
  const created = await createOrder(jar, {
    customerName: "ป้าแดง",
    items: [
      {
        name: "ชาไทยเย็น",
        quantity: 1,
        unitPrice: 3000,
        options: [{ name: "เย็น" }],
      },
    ],
  });
  expect(created.status).toBe(201);

  const draft = (await created.json()) as {
    order: { id: string; version: number };
  };

  const confirmed = await confirmOrder(jar, draft.order.id, {
    version: draft.order.version,
  });
  expect(confirmed.status).toBe(200);

  return (await confirmed.json()) as {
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

describe("POST /api/orders/:id/payment", () => {
  it("ตอบ 401 เมื่อยังไม่ได้ล็อกอิน", async () => {
    const response = await recordPayment(
      new CookieJar(),
      "00000000-0000-4000-8000-000000000000",
      { version: 1, status: "paid", method: "cash" },
    );

    expect(response.status).toBe(401);
    expect(await response.json()).toMatchObject({
      error: { code: "unauthenticated" },
    });
  });

  it("บันทึกเงินสดเป็นชำระแล้วพร้อมเวลา ผู้ทำ และประวัติ", async () => {
    const staff = await signedInUser("staff");
    const confirmed = await confirmedOrder(staff.jar);

    const response = await recordPayment(staff.jar, confirmed.order.id, {
      version: confirmed.order.version,
      status: "paid",
      method: "cash",
      amountReceived: 5000,
    });

    expect(response.status).toBe(200);

    const body = (await response.json()) as {
      order: { version: number };
      payment: {
        status: string;
        method: string;
        paidAt: string | null;
        amountReceived: number | null;
        transferReference: string | null;
      };
    };

    expect(body.order.version).toBe(confirmed.order.version + 1);
    expect(body.payment).toMatchObject({
      status: "paid",
      method: "cash",
      amountReceived: 5000,
      transferReference: null,
    });
    expect(body.payment.paidAt).not.toBeNull();

    const stored = await getPayment(confirmed.order.id);
    expect(stored).toMatchObject({
      status: "paid",
      method: "cash",
      amount_received: 5000,
      updated_by: staff.appUserId,
    });
    expect(stored?.paid_at).not.toBeNull();

    const history = await getPaymentHistory(confirmed.order.id);
    expect(history).toHaveLength(1);
    expect(history[0]).toMatchObject({
      from_status: "unpaid",
      to_status: "paid",
      method: "cash",
      amount_received: 5000,
      changed_by: staff.appUserId,
    });

    const detail = await getOrderForEdit(client, confirmed.order.id);
    expect(detail?.payment).toMatchObject({ status: "paid", method: "cash" });
    expect(detail?.paymentHistory).toHaveLength(1);
    expect(detail?.paymentHistory[0]).toMatchObject({
      fromStatus: "unpaid",
      toStatus: "paid",
      changedByName: "ผู้ทดสอบการชำระเงิน",
    });
  });

  it("แก้รายละเอียดของการชำระที่ paid อยู่ได้โดยไม่เปลี่ยน paid_at และเก็บประวัติเพิ่ม", async () => {
    const staff = await signedInUser("staff");
    const confirmed = await confirmedOrder(staff.jar);

    const first = await recordPayment(staff.jar, confirmed.order.id, {
      version: confirmed.order.version,
      status: "paid",
      method: "cash",
      amountReceived: 5000,
    });
    const firstBody = (await first.json()) as {
      order: { version: number };
      payment: { paidAt: string };
    };

    const second = await recordPayment(staff.jar, confirmed.order.id, {
      version: firstBody.order.version,
      status: "paid",
      method: "transfer",
      amountReceived: 7000,
      transferReference: "TRX-123",
    });
    expect(second.status).toBe(200);

    const secondBody = (await second.json()) as {
      order: { version: number };
      payment: { paidAt: string; method: string; transferReference: string };
    };
    expect(secondBody.payment.method).toBe("transfer");
    expect(secondBody.payment.transferReference).toBe("TRX-123");
    expect(secondBody.payment.paidAt).toBe(firstBody.payment.paidAt);

    const history = await getPaymentHistory(confirmed.order.id);
    expect(history.map((row) => `${row.from_status}->${row.to_status}`)).toEqual([
      "unpaid->paid",
      "paid->paid",
    ]);
    expect(history[1]).toMatchObject({
      method: "transfer",
      amount_received: 7000,
      transfer_reference: "TRX-123",
      changed_by: staff.appUserId,
    });
  });

  it("เปลี่ยนกลับเป็นยังไม่ชำระได้และล้างวิธีจ่าย เวลา และรายละเอียด", async () => {
    const staff = await signedInUser("staff");
    const confirmed = await confirmedOrder(staff.jar);

    const paid = await recordPayment(staff.jar, confirmed.order.id, {
      version: confirmed.order.version,
      status: "paid",
      method: "transfer",
      amountReceived: 7000,
      transferReference: "TRX-999",
    });
    const paidBody = (await paid.json()) as { order: { version: number } };

    const unpaid = await recordPayment(staff.jar, confirmed.order.id, {
      version: paidBody.order.version,
      status: "unpaid",
    });
    expect(unpaid.status).toBe(200);

    const unpaidBody = (await unpaid.json()) as {
      order: { version: number };
      payment: {
        status: string;
        method: string | null;
        paidAt: string | null;
        amountReceived: number | null;
        transferReference: string | null;
      };
    };
    expect(unpaidBody.payment).toEqual({
      status: "unpaid",
      method: null,
      paidAt: null,
      amountReceived: null,
      transferReference: null,
    });

    const stored = await getPayment(confirmed.order.id);
    expect(stored).toMatchObject({
      status: "unpaid",
      method: null,
      paid_at: null,
      amount_received: null,
      transfer_reference: null,
    });

    const history = await getPaymentHistory(confirmed.order.id);
    expect(history.map((row) => `${row.from_status}->${row.to_status}`)).toEqual([
      "unpaid->paid",
      "paid->unpaid",
    ]);
  });

  it("ชำระแล้วโดยไม่ระบุวิธีจ่ายได้ 422 และไม่เขียนอะไร", async () => {
    const staff = await signedInUser("staff");
    const confirmed = await confirmedOrder(staff.jar);

    const response = await recordPayment(staff.jar, confirmed.order.id, {
      version: confirmed.order.version,
      status: "paid",
    });

    expect(response.status).toBe(422);
    expect(await response.json()).toMatchObject({
      error: { code: "invalid_payment" },
    });
    expect(await getPayment(confirmed.order.id)).toBeNull();
    expect(await getPaymentHistory(confirmed.order.id)).toHaveLength(0);
    expect((await getOrder(confirmed.order.id)).version).toBe(
      confirmed.order.version,
    );
  });

  it("ออเดอร์ร่างยังบันทึกการชำระไม่ได้และได้ 409", async () => {
    const staff = await signedInUser("staff");

    const created = await createOrder(staff.jar, {
      items: [{ name: "ชาไทย", quantity: 1, unitPrice: 3000 }],
    });
    const draft = (await created.json()) as {
      order: { id: string; version: number };
    };

    const response = await recordPayment(staff.jar, draft.order.id, {
      version: draft.order.version,
      status: "paid",
      method: "cash",
    });

    expect(response.status).toBe(409);
    expect(await response.json()).toMatchObject({
      error: { code: "not_payable" },
    });
    expect(await getPayment(draft.order.id)).toBeNull();
    expect((await getOrder(draft.order.id)).version).toBe(draft.order.version);
  });

  it("คนที่ใช้ version เก่าได้ 409 และการชำระของคนแรกไม่ถูกทับ", async () => {
    const staff = await signedInUser("staff");
    const confirmed = await confirmedOrder(staff.jar);

    const first = await recordPayment(staff.jar, confirmed.order.id, {
      version: confirmed.order.version,
      status: "paid",
      method: "cash",
    });
    expect(first.status).toBe(200);

    const stale = await recordPayment(staff.jar, confirmed.order.id, {
      version: confirmed.order.version,
      status: "paid",
      method: "transfer",
    });

    expect(stale.status).toBe(409);
    expect(await stale.json()).toMatchObject({
      error: { code: "version_conflict" },
    });

    const stored = await getPayment(confirmed.order.id);
    expect(stored).toMatchObject({ status: "paid", method: "cash" });
    expect(await getPaymentHistory(confirmed.order.id)).toHaveLength(1);
  });

  it("ปฏิเสธสถานะหรือจำนวนเงินที่ไม่ถูกต้องด้วย 422", async () => {
    const staff = await signedInUser("staff");
    const confirmed = await confirmedOrder(staff.jar);

    const badStatus = await recordPayment(staff.jar, confirmed.order.id, {
      version: confirmed.order.version,
      status: "refunded",
      method: "cash",
    });
    expect(badStatus.status).toBe(422);

    const badAmount = await recordPayment(staff.jar, confirmed.order.id, {
      version: confirmed.order.version,
      status: "paid",
      method: "cash",
      amountReceived: -1,
    });
    expect(badAmount.status).toBe(422);

    const badMethod = await recordPayment(staff.jar, confirmed.order.id, {
      version: confirmed.order.version,
      status: "paid",
      method: "card",
    });
    expect(badMethod.status).toBe(422);

    expect(await getPayment(confirmed.order.id)).toBeNull();
  });
});
