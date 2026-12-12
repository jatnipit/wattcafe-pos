import { createClient } from "@supabase/supabase-js";
import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";

import {
  findLinkedStaff,
  issueLineLinkCode,
  redeemLineLinkCode,
  unlinkLineAccount,
} from "@/src/auth/line-links";
import { createSupabaseMessageStore } from "@/src/db/supabase-store";
import type { LineMessage } from "@/src/line/client";
import { hashLinkCode } from "@/src/line/link";
import { loadMatchDictionary } from "@/src/matching/dictionary";

import {
  CookieJar,
  createAdminClient,
  createAuthUser,
  deleteCreatedAuthUsers,
  signIn,
  uniqueEmail,
} from "./support/auth";
import { createTestSql, resetData } from "./support/db";
import {
  textMessageEvent,
  webhookPayload,
  webhookRequest,
} from "./support/fixtures";
import { createTestWebhook } from "./support/webhook";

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
const PEPPER = "test-link-code-pepper";
const BASE_TIME = 1_790_000_000_000;
const LINE_A = "Ulink00000000000000000000000A";
const LINE_B = "Ulink00000000000000000000000B";

const sql = createTestSql();
const client = createClient(
  process.env.SUPABASE_URL as string,
  process.env.SUPABASE_SERVICE_ROLE_KEY as string,
  { auth: { persistSession: false, autoRefreshToken: false } },
);

type AccountRow = {
  id: string;
  email: string;
  display_name: string;
};

async function seedAccount(
  overrides: {
    displayName?: string;
    status?: "active" | "suspended";
    lineUserId?: string | null;
  } = {},
): Promise<AccountRow> {
  const lineUserId = overrides.lineUserId ?? null;

  const { data, error } = await client
    .from("users")
    .insert({
      email: uniqueEmail("link"),
      display_name: overrides.displayName ?? "พนักงานผูกบัญชี",
      role: "staff",
      status: overrides.status ?? "active",
      line_user_id: lineUserId,
      line_linked_at: lineUserId ? new Date().toISOString() : null,
    })
    .select("id, email, display_name")
    .single();

  if (error) throw error;
  return data as AccountRow;
}

async function issueCode(accountId: string): Promise<string> {
  const result = await issueLineLinkCode(client, accountId, PEPPER);
  if (!result.ok) throw new Error(`ออกโค้ดไม่สำเร็จ: ${result.reason}`);
  return result.code;
}

function webhook(
  reply: (input: {
    replyToken: string;
    messages: LineMessage[];
  }) => Promise<void>,
) {
  return createTestWebhook({
    channelSecret: CHANNEL_SECRET,
    store: createSupabaseMessageStore(client),
    loadDictionary: () => loadMatchDictionary(client),
    findLinkedStaff: (lineUserId) => findLinkedStaff(client, lineUserId),
    hashLinkCode: (code) => hashLinkCode(PEPPER, code),
    redeemLinkCode: (input) => redeemLineLinkCode(client, input),
    reply,
  });
}

function replyRecorder() {
  const replies: {
    replyToken: string;
    messages: LineMessage[];
    text: string;
  }[] = [];

  return {
    replies,
    reply: async (input: {
      replyToken: string;
      messages: LineMessage[];
    }) => {
      replies.push({
        ...input,
        text: input.messages
          .flatMap((message) => (message.type === "text" ? [message.text] : []))
          .join("\n"),
      });
    },
  };
}

let eventCounter = 0;

function nextEventId(): string {
  eventCounter += 1;
  return `01HLINKTEST${String(eventCounter).padStart(10, "0")}`;
}

async function send(
  userId: string,
  text: string,
  reply: (input: {
    replyToken: string;
    messages: LineMessage[];
  }) => Promise<void>,
  replyToken = `rt-${eventCounter}`,
) {
  return webhook(reply)(
    webhookRequest({
      channelSecret: CHANNEL_SECRET,
      payload: webhookPayload([
        textMessageEvent({
          webhookEventId: nextEventId(),
          userId,
          text,
          replyToken,
          timestamp: BASE_TIME + eventCounter * 1_000,
        }),
      ]),
    }),
  );
}

beforeEach(async () => {
  await resetData(sql);
  process.env.LINE_LINK_CODE_PEPPER = PEPPER;
});

afterAll(async () => {
  await deleteCreatedAuthUsers();
  await sql.end({ timeout: 5 });
});

describe("คำสั่ง ผูก <รหัส>", () => {
  it("ผูก LINE กับบัญชีและตอบยืนยันด้วย reply token", async () => {
    const account = await seedAccount();
    const code = await issueCode(account.id);
    const { replies, reply } = replyRecorder();

    const response = await send(LINE_A, `ผูก ${code}`, reply, "rt-link-ok");

    expect(response.status).toBe(200);
    expect(await response.json()).toMatchObject({
      linked: 1,
      linkFailed: 0,
      recorded: 0,
    });

    expect(replies).toHaveLength(1);
    expect(replies[0].replyToken).toBe("rt-link-ok");
    expect(replies[0].text).toContain(account.display_name);

    const [user] = await sql<
      { line_user_id: string | null; line_linked_at: Date | null }[]
    >`select line_user_id, line_linked_at from public.users where id = ${account.id}`;
    expect(user.line_user_id).toBe(LINE_A);
    expect(user.line_linked_at).not.toBeNull();

    const [codeRow] = await sql<{ used_at: Date | null }[]>`
      select used_at from public.line_link_codes
      where user_id = ${account.id}
      order by created_at desc
      limit 1
    `;
    expect(codeRow.used_at).not.toBeNull();

    const [attempt] = await sql<{ outcome: string }[]>`
      select outcome from public.line_link_attempts
      where line_user_id = ${LINE_A}
      order by attempted_at desc
      limit 1
    `;
    expect(attempt.outcome).toBe("ok");
  });

  it("ไม่ผูกซ้ำเมื่อ LINE ส่ง event เดิมมาอีก", async () => {
    const account = await seedAccount();
    const code = await issueCode(account.id);
    const payload = webhookPayload([
      textMessageEvent({
        webhookEventId: "01HLINKDUP0000000000000001",
        userId: LINE_A,
        text: `ผูก ${code}`,
        replyToken: "rt-duplicate",
        timestamp: BASE_TIME,
      }),
    ]);

    const { replies, reply } = replyRecorder();
    const handler = webhook(reply);
    const request = () =>
      webhookRequest({ channelSecret: CHANNEL_SECRET, payload });

    const first = await handler(request());
    const second = await handler(request());

    expect(await first.json()).toMatchObject({ linked: 1, duplicate: 0 });
    expect(await second.json()).toMatchObject({
      linked: 0,
      linkFailed: 0,
      duplicate: 1,
    });

    // ตอบเฉพาะครั้งแรก และไม่กินโควตาการลองเพิ่ม
    expect(replies).toHaveLength(1);

    const [count] = await sql<{ attempts: number }[]>`
      select count(*)::int as attempts from public.line_link_attempts
      where line_user_id = ${LINE_A}
    `;
    expect(count.attempts).toBe(1);
  });

  it("ไม่ประมวลผลข้อความจากกลุ่ม แม้ผู้ส่งจะผูกแล้ว", async () => {
    const account = await seedAccount();
    const code = await issueCode(account.id);
    const { replies, reply } = replyRecorder();

    const response = await webhook(reply)(
      webhookRequest({
        channelSecret: CHANNEL_SECRET,
        payload: webhookPayload([
          {
            ...textMessageEvent({
              webhookEventId: "01HLINKGROUP00000000000001",
              userId: LINE_A,
              text: `ผูก ${code}`,
              replyToken: "rt-group",
              timestamp: BASE_TIME,
            }),
            source: { type: "group", groupId: "Cgroup", userId: LINE_A },
          },
        ]),
      }),
    );

    expect(await response.json()).toMatchObject({
      ignored: 1,
      linked: 0,
      linkFailed: 0,
    });
    expect(replies).toHaveLength(0);

    const [user] = await sql<{ line_user_id: string | null }[]>`
      select line_user_id from public.users where id = ${account.id}
    `;
    expect(user.line_user_id).toBeNull();

    const [codeRow] = await sql<{ used_at: Date | null }[]>`
      select used_at from public.line_link_codes where user_id = ${account.id}
    `;
    expect(codeRow.used_at).toBeNull();
  });

  it("ตอบรหัสผิดและไม่ผูกบัญชี", async () => {
    const account = await seedAccount();
    const { replies, reply } = replyRecorder();

    const response = await send(LINE_A, "ผูก 000000", reply);

    expect(await response.json()).toMatchObject({ linkFailed: 1, linked: 0 });
    expect(replies[0].text).toContain("รหัสไม่ถูกต้อง");

    const [user] = await sql<{ line_user_id: string | null }[]>`
      select line_user_id from public.users where id = ${account.id}
    `;
    expect(user.line_user_id).toBeNull();

    const [attempt] = await sql<{ outcome: string }[]>`
      select outcome from public.line_link_attempts
      where line_user_id = ${LINE_A}
    `;
    expect(attempt.outcome).toBe("code_not_found");
  });

  it("ตอบรหัสหมดอายุและไม่ผูกบัญชี", async () => {
    const account = await seedAccount();
    const code = await issueCode(account.id);

    await sql`
      update public.line_link_codes
         set created_at = now() - interval '11 minutes',
             expires_at = now() - interval '1 minute'
       where user_id = ${account.id}
    `;

    const { replies, reply } = replyRecorder();
    await send(LINE_A, `ผูก ${code}`, reply);

    expect(replies[0].text).toContain("หมดอายุ");

    const [user] = await sql<{ line_user_id: string | null }[]>`
      select line_user_id from public.users where id = ${account.id}
    `;
    expect(user.line_user_id).toBeNull();
  });

  it("ออก رหัสใหม่แล้วรหัสเก่าที่ไม่ถูกใช้ใช้ไม่ได้", async () => {
    const account = await seedAccount();
    const oldCode = await issueCode(account.id);
    const newCode = await issueCode(account.id);

    const first = replyRecorder();
    await send(LINE_A, `ผูก ${oldCode}`, first.reply);
    expect(first.replies[0].text).toContain("รหัสไม่ถูกต้อง");

    const [userBefore] = await sql<{ line_user_id: string | null }[]>`
      select line_user_id from public.users where id = ${account.id}
    `;
    expect(userBefore.line_user_id).toBeNull();

    const second = replyRecorder();
    await send(LINE_A, `ผูก ${newCode}`, second.reply);
    expect(second.replies[0].text).toContain(account.display_name);
  });

  it("จำกัดการลอง 5 ครั้งต่อ 10 นาที", async () => {
    const account = await seedAccount();
    const code = await issueCode(account.id);
    const wrongCode = code === "000000" ? "000001" : "000000";

    for (let attempt = 0; attempt < 5; attempt += 1) {
      const { replies, reply } = replyRecorder();
      await send(LINE_A, `ผูก ${wrongCode}`, reply);
      expect(replies[0].text).toContain("รหัสไม่ถูกต้อง");
    }

    const limited = replyRecorder();
    const response = await send(LINE_A, `ผูก ${code}`, limited.reply);

    expect(await response.json()).toMatchObject({ linkFailed: 1 });
    expect(limited.replies[0].text).toContain("ลองหลายครั้งเกินไป");

    const [user] = await sql<{ line_user_id: string | null }[]>`
      select line_user_id from public.users where id = ${account.id}
    `;
    expect(user.line_user_id).toBeNull();

    const [count] = await sql<{ attempts: number }[]>`
      select count(*)::int as attempts from public.line_link_attempts
      where line_user_id = ${LINE_A}
    `;
    expect(count.attempts).toBe(5);
  });
});

describe("ข้อจำกัดหนึ่ง LINE ต่อบัญชี หนึ่งบัญชีต่อ LINE", () => {
  it("LINE หนึ่งบัญชีผูกได้บัญชีเดียว", async () => {
    const first = await seedAccount({ displayName: "คนแรก" });
    const second = await seedAccount({ displayName: "คนที่สอง" });

    await send(LINE_A, `ผูก ${await issueCode(first.id)}`, replyRecorder().reply);

    const { replies, reply } = replyRecorder();
    const response = await send(
      LINE_A,
      `ผูก ${await issueCode(second.id)}`,
      reply,
    );

    expect(await response.json()).toMatchObject({ linkFailed: 1 });
    expect(replies[0].text).toContain("LINE นี้ผูกกับบัญชีอยู่แล้ว");

    const rows = await sql<{ id: string; line_user_id: string | null }[]>`
      select id, line_user_id from public.users order by created_at
    `;
    expect(rows.find((row) => row.id === first.id)?.line_user_id).toBe(LINE_A);
    expect(rows.find((row) => row.id === second.id)?.line_user_id).toBeNull();
  });

  it("บัญชีหนึ่งผูก LINE ได้บัญชีเดียว", async () => {
    const account = await seedAccount({ lineUserId: LINE_A });

    const issued = await issueLineLinkCode(client, account.id, PEPPER);
    expect(issued).toEqual({ ok: false, reason: "already_linked" });

    // จำลองรหัสที่ยังค้างอยู่ก่อนบัญชีถูกผูกจากที่อื่น
    await sql`
      insert into public.line_link_codes (user_id, code_hash, expires_at)
      values (
        ${account.id},
        ${await hashLinkCode(PEPPER, "777777")},
        now() + interval '10 minutes'
      )
    `;

    const { replies, reply } = replyRecorder();
    await send(LINE_B, "ผูก 777777", reply);

    expect(replies[0].text).toContain("บัญชีนี้ผูก LINE อื่นไว้แล้ว");

    const [user] = await sql<{ line_user_id: string | null }[]>`
      select line_user_id from public.users where id = ${account.id}
    `;
    expect(user.line_user_id).toBe(LINE_A);

    const [other] = await sql<{ id: string | null }[]>`
      select id from public.users where line_user_id = ${LINE_B}
    `;
    expect(other?.id ?? null).toBeNull();
  });
});

describe("ผู้ส่งที่ไม่ผูก LINE", () => {
  it("ข้อความปกติไม่ถูกบันทึกเป็นออเดอร์และไม่ได้รับการตอบ", async () => {
    const { replies, reply } = replyRecorder();

    const response = await send(
      "Ustranger00000000000000000001",
      "โกโก้ปั่น 2 แก้วครับ",
      reply,
    );

    expect(await response.json()).toMatchObject({
      recorded: 0,
      duplicate: 0,
      ignored: 1,
      linked: 0,
      linkFailed: 0,
    });
    expect(replies).toHaveLength(0);

    const [counts] = await sql<
      { messages: number; orders: number; events: number }[]
    >`
      select
        (select count(*)::int from public.messages) as messages,
        (select count(*)::int from public.orders) as orders,
        (select count(*)::int from public.webhook_events) as events
    `;
    expect(counts).toEqual({ messages: 0, orders: 0, events: 0 });
  });

  it("Staff ที่ผูกแล้วส่งข้อความปกติสร้างออเดอร์ได้", async () => {
    await seedAccount({ lineUserId: LINE_A });
    const { replies, reply } = replyRecorder();

    const response = await send(LINE_A, "โกโก้ปั่น 2 แก้วครับ", reply);

    expect(await response.json()).toMatchObject({ recorded: 1, ignored: 0 });
    expect(replies).toHaveLength(0);

    const [order] = await sql<{ status: string; sender_line_user_id: string }[]>`
      select status, sender_line_user_id from public.orders
    `;
    expect(order.status).toBe("received");
    expect(order.sender_line_user_id).toBe(LINE_A);
  });

  it("Staff ที่ถูกระงับถูกเพิกเฉย", async () => {
    await seedAccount({ lineUserId: LINE_A, status: "suspended" });
    const { replies, reply } = replyRecorder();

    const response = await send(LINE_A, "โกโก้ปั่น 2 แก้วครับ", reply);

    expect(await response.json()).toMatchObject({ ignored: 1, recorded: 0 });
    expect(replies).toHaveLength(0);

    const [count] = await sql<{ orders: number }[]>`
      select count(*)::int as orders from public.orders
    `;
    expect(count.orders).toBe(0);
  });
});

describe("Super Admin ยกเลิกการเชื่อม", () => {
  it("ล้าง LINE และยกเลิกรหัสที่ยังไม่ถูกใช้ แล้วผู้ส่งกลับไปถูกเพิกเฉย", async () => {
    const account = await seedAccount({ lineUserId: LINE_A });

    await sql`
      insert into public.line_link_codes (user_id, code_hash, expires_at)
      values (
        ${account.id},
        ${await hashLinkCode(PEPPER, "888888")},
        now() + interval '10 minutes'
      )
    `;

    expect(await unlinkLineAccount(client, account.id)).toBe(true);

    const [user] = await sql<
      { line_user_id: string | null; line_linked_at: Date | null }[]
    >`select line_user_id, line_linked_at from public.users where id = ${account.id}`;
    expect(user.line_user_id).toBeNull();
    expect(user.line_linked_at).toBeNull();

    const [codeRow] = await sql<{ revoked_at: Date | null }[]>`
      select revoked_at from public.line_link_codes
      where user_id = ${account.id}
      order by created_at desc
      limit 1
    `;
    expect(codeRow.revoked_at).not.toBeNull();

    const { replies, reply } = replyRecorder();
    await send(LINE_A, "โกโก้ปั่น 2 แก้วครับ", reply);

    expect(replies).toHaveLength(0);
    const [count] = await sql<{ orders: number }[]>`
      select count(*)::int as orders from public.orders
    `;
    expect(count.orders).toBe(0);
  });

  it("คืน false เมื่อไม่พบบัญชี", async () => {
    expect(
      await unlinkLineAccount(client, "00000000-0000-4000-8000-000000000000"),
    ).toBe(false);
  });
});

async function signedInStaff(role: "staff" | "super_admin" = "staff") {
  const account = await createAuthUser({});
  const { data, error } = await createAdminClient()
    .from("users")
    .insert({
      supabase_user_id: account.id,
      email: account.email,
      display_name: "ผู้ทดสอบผูก LINE",
      role,
      status: "active",
    })
    .select("id")
    .single();

  if (error) throw error;

  return { signed: await signIn(account), user: data as { id: string } };
}

async function createLineCode(jar: CookieJar): Promise<Response> {
  cookieState.store = jar;
  const { POST } = await import("@/app/api/account/line-code/route");
  return POST();
}

describe("POST /api/account/line-code", () => {
  it("Staff สร้างรหัส 6 หลักได้และฐานข้อมูลเก็บเฉพาะ hash", async () => {
    const { signed, user } = await signedInStaff();

    const response = await createLineCode(signed.jar);
    expect(response.status).toBe(201);

    const body = (await response.json()) as {
      code: string;
      expiresAt: string;
    };
    expect(body.code).toMatch(/^\d{6}$/);
    expect(new Date(body.expiresAt).getTime()).toBeGreaterThan(Date.now());

    const [row] = await sql<{ code_hash: string; used_at: Date | null }[]>`
      select code_hash, used_at from public.line_link_codes
      where user_id = ${user.id}
    `;
    expect(row.code_hash).toBe(await hashLinkCode(PEPPER, body.code));
    expect(row.used_at).toBeNull();
  });

  it("ขอรหัสใหม่แล้วรหัสเดิมถูกยกเลิก", async () => {
    const { signed, user } = await signedInStaff();

    const first = (await (await createLineCode(signed.jar)).json()) as {
      code: string;
    };
    const second = (await (await createLineCode(signed.jar)).json()) as {
      code: string;
    };

    expect(first.code).not.toBe(second.code);

    const rows = await sql<
      { code_hash: string; used_at: Date | null; revoked_at: Date | null }[]
    >`
      select code_hash, used_at, revoked_at
      from public.line_link_codes
      where user_id = ${user.id}
      order by created_at
    `;

    expect(rows).toHaveLength(2);
    expect(rows[0].revoked_at).not.toBeNull();
    expect(rows[1].revoked_at).toBeNull();
  });

  it("บัญชีที่ผูก LINE แล้วขอรหัสใหม่ไม่ได้", async () => {
    const { signed, user } = await signedInStaff();

    await sql`
      update public.users
         set line_user_id = ${LINE_A}, line_linked_at = now()
       where id = ${user.id}
    `;

    const response = await createLineCode(signed.jar);
    expect(response.status).toBe(409);
    expect(await response.json()).toMatchObject({
      error: { code: "already_linked" },
    });
  });

  it("ยังไม่ล็อกอินได้ 401", async () => {
    cookieState.store = new CookieJar();
    const { POST } = await import("@/app/api/account/line-code/route");

    const response = await POST();
    expect(response.status).toBe(401);
  });
});
