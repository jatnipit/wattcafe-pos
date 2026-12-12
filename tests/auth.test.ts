import { NextRequest } from "next/server";
import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";

import { loadViewer } from "@/src/auth/viewer";

import {
  CookieJar,
  createAdminClient,
  createAuthUser,
  createSessionClient,
  deleteCreatedAuthUsers,
  jarFromSetCookies,
  makeSessionExpiring,
  signIn,
  uniqueEmail,
  type SignedIn,
} from "./support/auth";
import { createTestSql, resetData } from "./support/db";

/**
 * route handler เรียก `cookies()` ของ Next ซึ่งไม่มี request context ในเทสต์
 * จึงสลับถุง cookie ที่ mock คืนให้ก่อนเรียกแต่ละครั้ง
 * ถุงเดียวกับที่ `createServerClient` เขียนตอนล็อกอิน = cookie จริงที่แอปจะอ่าน
 */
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

type SeededUser = {
  id: string;
  email: string;
  display_name: string;
  role: "staff" | "super_admin";
  status: "active" | "suspended";
};

/**
 * สร้างแถว public.users โดยตรงด้วย service_role
 *
 * `supabaseUserId: null` คือสถานะ "บัญชีสร้างล่วงหน้าแต่ยังไม่เคยล็อกอิน"
 * ซึ่งเป็นทางเข้าปกติของระบบ (ADR-0004) ไม่ใช่กรณีพิเศษ
 */
async function seedUser(
  overrides: {
    email?: string;
    displayName?: string;
    role?: "staff" | "super_admin";
    status?: "active" | "suspended";
    supabaseUserId?: string | null;
    lineUserId?: string | null;
  } = {},
): Promise<SeededUser> {
  const lineUserId = overrides.lineUserId ?? null;

  const { data, error } = await createAdminClient()
    .from("users")
    .insert({
      email: overrides.email ?? uniqueEmail("staff"),
      display_name: overrides.displayName ?? "พนักงานทดสอบ",
      role: overrides.role ?? "staff",
      status: overrides.status ?? "active",
      supabase_user_id: overrides.supabaseUserId ?? null,
      line_user_id: lineUserId,
      line_linked_at: lineUserId ? new Date().toISOString() : null,
    })
    .select("id, email, display_name, role, status")
    .single();

  if (error) throw error;
  return data as SeededUser;
}

/** บัญชีที่ผูกกับ auth user แล้วและล็อกอินอยู่ */
async function signedInUser(
  role: "staff" | "super_admin" = "staff",
): Promise<{ signed: SignedIn; user: SeededUser }> {
  const account = await createAuthUser({});
  const user = await seedUser({
    email: account.email,
    role,
    supabaseUserId: account.id,
  });
  const signed = await signIn(account);
  return { signed, user };
}

function jsonRequest(path: string, method: string, body: unknown): NextRequest {
  return new NextRequest(`http://localhost${path}`, {
    method,
    body: JSON.stringify(body),
    headers: { "content-type": "application/json" },
  });
}

async function getUsers(jar: CookieJar): Promise<Response> {
  cookieState.store = jar;
  const { GET } = await import("@/app/api/admin/users/route");
  return GET();
}

async function postUser(
  jar: CookieJar,
  body: Record<string, unknown>,
): Promise<Response> {
  cookieState.store = jar;
  const { POST } = await import("@/app/api/admin/users/route");
  return POST(jsonRequest("/api/admin/users", "POST", body));
}

async function patchUser(
  jar: CookieJar,
  id: string,
  body: Record<string, unknown>,
): Promise<Response> {
  cookieState.store = jar;
  const { PATCH } = await import("@/app/api/admin/users/[id]/route");
  return PATCH(jsonRequest(`/api/admin/users/${id}`, "PATCH", body), {
    params: Promise.resolve({ id }),
  });
}

beforeEach(async () => {
  await resetData(sql);
});

afterAll(async () => {
  await deleteCreatedAuthUsers();
  await sql.end({ timeout: 5 });
});

describe("loadViewer: ผูกบัญชีและอ่านสิทธิ์จากฐานข้อมูล", () => {
  it("ผูก supabase_user_id ให้บัญชีที่สร้างล่วงหน้าด้วยอีเมลตอนล็อกอินครั้งแรก", async () => {
    const account = await createAuthUser({});
    const seeded = await seedUser({ email: account.email });
    const signed = await signIn(account);

    expect(seeded.id).toBeTruthy();

    const lookup = await loadViewer(signed.client);

    expect(lookup.kind).toBe("viewer");
    if (lookup.kind !== "viewer") return;

    expect(lookup.viewer.id).toBe(seeded.id);
    expect(lookup.viewer.email).toBe(account.email);
    expect(lookup.viewer.role).toBe("staff");

    const [row] = await sql<{ supabase_user_id: string | null }[]>`
      select supabase_user_id from public.users where id = ${seeded.id}
    `;
    expect(row.supabase_user_id).toBe(account.id);
  });

  it("อ่านบทบาทใหม่จากฐานข้อมูลทุกครั้งโดยไม่ต้องออก token ใหม่", async () => {
    const { signed, user } = await signedInUser("staff");

    const first = await loadViewer(signed.client);
    expect(first.kind === "viewer" && first.viewer.role).toBe("staff");

    const { error } = await createAdminClient()
      .from("users")
      .update({ role: "super_admin" })
      .eq("id", user.id);
    expect(error).toBeNull();

    // client เดิมถือ access token เดิม — role ต้องเปลี่ยนตามฐานข้อมูล
    const second = await loadViewer(signed.client);
    expect(second.kind === "viewer" && second.viewer.role).toBe("super_admin");
  });

  it("แยกคำขอที่ไม่มี session ออกจากคำขอที่ล็อกอินแล้วแต่ไม่มีบัญชี", async () => {
    const anonymous = await loadViewer(createSessionClient(new CookieJar()));
    expect(anonymous.kind).toBe("anonymous");

    const account = await createAuthUser({});
    const outsider = await signIn(account);
    expect(await loadViewer(outsider.client)).toEqual({ kind: "unregistered" });
  });

  it("คืนสถานะ suspended ให้ผู้เรียกตัดสินใจ ไม่ถือว่าใช้ได้", async () => {
    const { signed, user } = await signedInUser("staff");

    const { error } = await createAdminClient()
      .from("users")
      .update({ status: "suspended" })
      .eq("id", user.id);
    expect(error).toBeNull();

    const lookup = await loadViewer(signed.client);
    expect(lookup.kind).toBe("viewer");
    if (lookup.kind !== "viewer") return;
    expect(lookup.viewer.status).toBe("suspended");
  });

  it("ไม่ผูกอีเมลของบัญชีที่ผูก auth user อื่นไปแล้วให้ผู้ใช้คนใหม่", async () => {
    const owner = await createAuthUser({});
    const seeded = await seedUser({
      email: owner.email,
      supabaseUserId: owner.id,
    });

    // auth user คนละคนแต่อีเมลเดียวกัน (จำลองกรณีอีเมลถูกใช้ซ้ำ)
    const impostor = await signIn({
      email: owner.email,
      password: owner.password,
    });

    const lookup = await loadViewer(impostor.client);
    expect(lookup.kind).toBe("viewer");
    if (lookup.kind !== "viewer") return;
    expect(lookup.viewer.id).toBe(seeded.id);

    const [row] = await sql<{ supabase_user_id: string | null }[]>`
      select supabase_user_id from public.users where id = ${seeded.id}
    `;
    expect(row.supabase_user_id).toBe(owner.id);
  });
});

describe("GET /api/admin/users", () => {
  it("ตอบ 401 เมื่อยังไม่ได้ล็อกอิน", async () => {
    const response = await getUsers(new CookieJar());

    expect(response.status).toBe(401);
    expect(await response.json()).toMatchObject({
      error: { code: "unauthenticated" },
    });
  });

  it("ตอบ 403 ให้ Staff ที่ล็อกอินแล้ว", async () => {
    const { signed } = await signedInUser("staff");

    const response = await getUsers(signed.jar);

    expect(response.status).toBe(403);
    expect(await response.json()).toMatchObject({
      error: { code: "forbidden" },
    });
  });

  it("ตอบ 403 ให้บัญชีที่ถูกระงับแม้ token ยังไม่หมดอายุ", async () => {
    const { signed, user } = await signedInUser("super_admin");
    await createAdminClient()
      .from("users")
      .update({ status: "suspended" })
      .eq("id", user.id);

    const response = await getUsers(signed.jar);

    expect(response.status).toBe(403);
  });

  it("ตอบ 403 ให้ผู้ใช้ที่ล็อกอินแล้วแต่ยังไม่มีบัญชีในระบบ", async () => {
    const outsider = await signIn(await createAuthUser({}));

    const response = await getUsers(outsider.jar);

    expect(response.status).toBe(403);
  });

  it("คืนรายชื่อบัญชีให้ Super Admin", async () => {
    const { signed } = await signedInUser("super_admin");

    const response = await getUsers(signed.jar);

    expect(response.status).toBe(200);
    const body = (await response.json()) as { users: { email: string }[] };
    expect(body.users).toHaveLength(1);
    expect(body.users[0].email).toBe(signed.email);
  });
});

describe("POST /api/admin/users", () => {
  it("สร้างบัญชี Staff และ auth user ที่ยืนยันอีเมลแล้ว", async () => {
    const { signed } = await signedInUser("super_admin");
    const email = uniqueEmail("newstaff");

    const response = await postUser(signed.jar, {
      email,
      displayName: "  พนักงาน   ใหม่ ",
    });

    expect(response.status).toBe(201);
    const body = (await response.json()) as {
      user: { id: string; email: string; displayName: string; role: string };
    };
    expect(body.user.email).toBe(email);
    expect(body.user.displayName).toBe("พนักงาน ใหม่");
    expect(body.user.role).toBe("staff");

    const [row] = await sql<{ supabase_user_id: string | null; role: string }[]>`
      select supabase_user_id, role from public.users where id = ${body.user.id}
    `;
    expect(row.role).toBe("staff");
    expect(row.supabase_user_id).not.toBeNull();

    const authUserId = row.supabase_user_id as string;
    const { data, error } = await createAdminClient().auth.admin.getUserById(
      authUserId,
    );
    expect(error).toBeNull();
    const authUser = data.user;
    if (!authUser) throw new Error("ไม่พบ auth user ที่เพิ่งสร้าง");
    expect(authUser.email).toBe(email);
    expect(authUser.email_confirmed_at).toBeTruthy();
    // admin API ไม่ส่งฟิลด์นี้กลับมาเมื่อยังไม่เคยล็อกอิน
    expect(authUser.last_sign_in_at ?? null).toBeNull();
  });

  it("ตอบ 409 เมื่ออีเมลมีบัญชีอยู่แล้ว", async () => {
    const { signed } = await signedInUser("super_admin");
    const email = uniqueEmail("duplicate");

    const first = await postUser(signed.jar, {
      email,
      displayName: "คนแรก",
    });
    expect(first.status).toBe(201);

    const second = await postUser(signed.jar, {
      email,
      displayName: "คนที่สอง",
    });

    expect(second.status).toBe(409);
    expect(await second.json()).toMatchObject({
      error: { code: "duplicate_email" },
    });
  });

  it("ตอบ 422 เมื่ออีเมลหรือชื่อไม่ถูกต้อง", async () => {
    const { signed } = await signedInUser("super_admin");

    const badEmail = await postUser(signed.jar, {
      email: "not-an-email",
      displayName: "ชื่อ",
    });
    expect(badEmail.status).toBe(422);

    const badName = await postUser(signed.jar, {
      email: uniqueEmail("noname"),
      displayName: "   ",
    });
    expect(badName.status).toBe(422);
  });

  it("เมิน role ที่ส่งมา จึงเพิ่ม Super Admin จาก API ไม่ได้", async () => {
    const { signed } = await signedInUser("super_admin");

    const response = await postUser(signed.jar, {
      email: uniqueEmail("escalate"),
      displayName: "พยายามยกระดับ",
      role: "super_admin",
    });

    expect(response.status).toBe(201);
    expect(await response.json()).toMatchObject({
      user: { role: "staff" },
    });
  });
});

describe("PATCH /api/admin/users/[id]", () => {
  it("ระงับบัญชี Staff คนอื่นได้", async () => {
    const { signed } = await signedInUser("super_admin");
    const target = await seedUser({ displayName: "คนที่จะถูกระงับ" });

    const response = await patchUser(signed.jar, target.id, {
      status: "suspended",
    });

    expect(response.status).toBe(200);
    expect(await response.json()).toMatchObject({
      user: { id: target.id, status: "suspended" },
    });

    const [row] = await sql<{ status: string }[]>`
      select status from public.users where id = ${target.id}
    `;
    expect(row.status).toBe("suspended");
  });

  it("ตอบ 409 เมื่อพยายามระงับบัญชีของตัวเอง", async () => {
    const { signed, user } = await signedInUser("super_admin");

    const response = await patchUser(signed.jar, user.id, {
      status: "suspended",
    });

    expect(response.status).toBe(409);
    expect(await response.json()).toMatchObject({
      error: { code: "cannot_suspend_self" },
    });

    const [row] = await sql<{ status: string }[]>`
      select status from public.users where id = ${user.id}
    `;
    expect(row.status).toBe("active");
  });

  it("ตอบ 422 เมื่อ status ไม่อยู่ในรายการที่อนุญาต", async () => {
    const { signed } = await signedInUser("super_admin");
    const target = await seedUser();

    const response = await patchUser(signed.jar, target.id, {
      status: "deleted",
    });

    expect(response.status).toBe(422);
    expect(await response.json()).toMatchObject({
      error: { code: "invalid_status" },
    });
  });

  it("ตอบ 404 เมื่อไม่พบบัญชีหรือ id ไม่ใช่ UUID", async () => {
    const { signed } = await signedInUser("super_admin");

    const missing = await patchUser(
      signed.jar,
      "00000000-0000-4000-8000-000000000000",
      { status: "suspended" },
    );
    expect(missing.status).toBe(404);

    const malformed = await patchUser(signed.jar, "not-a-uuid", {
      status: "suspended",
    });
    expect(malformed.status).toBe(404);
  });

  it("ตอบ 403 ให้ Staff ที่พยายามแก้บัญชี", async () => {
    const { signed } = await signedInUser("staff");
    const target = await seedUser();

    const response = await patchUser(signed.jar, target.id, {
      status: "suspended",
    });

    expect(response.status).toBe(403);
  });

  it("Super Admin ยกเลิกการเชื่อม LINE ของบัญชีได้", async () => {
    const { signed } = await signedInUser("super_admin");
    const target = await seedUser({ lineUserId: "Ulinked0000000000000000000001" });

    const response = await patchUser(signed.jar, target.id, {
      action: "unlink_line",
    });

    expect(response.status).toBe(200);
    expect(await response.json()).toMatchObject({
      user: { id: target.id, lineUserId: null, lineLinkedAt: null },
    });

    const [row] = await sql<
      { line_user_id: string | null; line_linked_at: Date | null }[]
    >`select line_user_id, line_linked_at from public.users where id = ${target.id}`;
    expect(row.line_user_id).toBeNull();
    expect(row.line_linked_at).toBeNull();
  });

  it("ตอบ 403 ให้ Staff ที่พยายามยกเลิกการเชื่อม LINE", async () => {
    const { signed } = await signedInUser("staff");
    const target = await seedUser({ lineUserId: "Ulinked0000000000000000000002" });

    const response = await patchUser(signed.jar, target.id, {
      action: "unlink_line",
    });

    expect(response.status).toBe(403);

    const [row] = await sql<{ line_user_id: string | null }[]>`
      select line_user_id from public.users where id = ${target.id}
    `;
    expect(row.line_user_id).toBe("Ulinked0000000000000000000002");
  });
});

describe("proxy", () => {
  it("เด้งหน้าเว็บไป /login พร้อม ?next= เมื่อยังไม่มี session", async () => {
    const { proxy } = await import("@/proxy");

    const response = await proxy(
      new NextRequest("http://localhost/admin?tab=staff"),
    );

    expect(response.status).toBe(307);
    expect(response.headers.get("location")).toBe(
      "http://localhost/login?next=%2Fadmin%3Ftab%3Dstaff",
    );
  });

  it("ปล่อยผ่านหน้าเว็บเมื่อมี session", async () => {
    const { signed } = await signedInUser("staff");
    const { proxy } = await import("@/proxy");

    const response = await proxy(
      new NextRequest("http://localhost/admin", {
        headers: { cookie: signed.jar.toHeader() },
      }),
    );

    expect(response.status).toBe(200);
    expect(response.headers.get("location")).toBeNull();
  });

  it("refresh access token ที่ใกล้หมดอายุแล้วให้ cookie ใหม่ที่ใช้ต่อได้", async () => {
    const { signed } = await signedInUser("staff");
    makeSessionExpiring(signed.jar, 30);

    const { proxy } = await import("@/proxy");
    const response = await proxy(
      new NextRequest("http://localhost/", {
        headers: { cookie: signed.jar.toHeader() },
      }),
    );

    expect(response.status).toBe(200);

    const refreshed = jarFromSetCookies(response.headers.getSetCookie());
    expect(refreshed.names().length).toBeGreaterThan(0);

    // cookie ที่ได้จาก response ต้องใช้งานได้จริง ไม่ใช่แค่ถูกเขียนลง header
    expect(await loadViewer(createSessionClient(refreshed))).toMatchObject({
      kind: "viewer",
    });
  });

  it("ไม่เปลี่ยนสถานะ API เป็น redirect เพราะ route handler ตอบ 401 เอง", async () => {
    const { proxy } = await import("@/proxy");

    const response = await proxy(
      new NextRequest("http://localhost/api/admin/users"),
    );

    expect(response.status).toBe(200);
    expect(response.headers.get("location")).toBeNull();
  });
});

describe("POST /auth/logout", () => {
  it("เพิกถอน refresh token เดิมทั้งระบบ ไม่ใช่แค่ลบ cookie", async () => {
    const { signed } = await signedInUser("staff");

    cookieState.store = signed.jar;
    const { POST } = await import("@/app/auth/logout/route");
    const response = await POST(
      new NextRequest("http://localhost/auth/logout", { method: "POST" }),
    );

    expect(response.status).toBe(303);

    // client ใหม่ที่ไม่มี cookie ลองใช้ refresh token เก่า — ต้องถูกปฏิเสธ
    const replay = await createSessionClient(
      new CookieJar(),
    ).auth.refreshSession({ refresh_token: signed.refreshToken });

    expect(replay.error).not.toBeNull();
    expect(replay.data.session).toBeNull();
  });
});
