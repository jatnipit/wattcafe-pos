import { NextRequest } from "next/server";
import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";

import { loadMatchDictionary } from "@/src/matching/dictionary";
import { suggestItems } from "@/src/matching/suggest-items";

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

async function signedInUser(role: "staff" | "super_admin") {
  const account = await createAuthUser({});
  const { error } = await createAdminClient().from("users").insert({
    supabase_user_id: account.id,
    email: account.email,
    display_name: "ผู้ทดสอบเมนู",
    role,
    status: "active",
  });

  if (error) throw error;
  return signIn(account);
}

async function postMenus(jar: CookieJar, body: unknown): Promise<Response> {
  cookieState.store = jar;
  const { POST } = await import("@/app/api/menus/route");

  return POST(
    new NextRequest("http://localhost/api/menus", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(body),
    }),
  );
}

async function cleanupTestMenus(): Promise<void> {
  await sql`delete from public.menus where name like 'ทดสอบ%'`;
}

async function countTestTerms(): Promise<number> {
  const [row] = await sql<{ count: number }[]>`
    select count(*)::int as count
    from public.priced_terms
    where normalized_term like 'ทดสอบ%'
  `;
  return row.count;
}

beforeEach(async () => {
  await resetData(sql);
  await cleanupTestMenus();
});

afterAll(async () => {
  await cleanupTestMenus();
  await deleteCreatedAuthUsers();
  await sql.end({ timeout: 5 });
});

describe("POST /api/menus สิทธิ์", () => {
  it("ตอบ 401 เมื่อยังไม่ได้ล็อกอิน", async () => {
    const response = await postMenus(new CookieJar(), {
      menus: [{ name: "ทดสอบ권한" }],
    });

    expect(response.status).toBe(401);
    expect(await response.json()).toMatchObject({
      error: { code: "unauthenticated" },
    });
  });

  it("ตอบ 403 ให้ Staff", async () => {
    const signed = await signedInUser("staff");

    const response = await postMenus(signed.jar, {
      menus: [{ name: "ทดสอบสิทธิ์" }],
    });

    expect(response.status).toBe(403);
    expect(await response.json()).toMatchObject({
      error: { code: "forbidden" },
    });
  });
});

describe("POST /api/menus เพิ่มเมนูหลายรายการ", () => {
  it("เพิ่มเมนูที่ใช้คำซ้ำกันได้ และสร้าง priced term ให้ทุกเมนู", async () => {
    const signed = await signedInUser("super_admin");

    const response = await postMenus(signed.jar, {
      menus: [
        { name: "ทดสอบชา", basePrice: 2500 },
        { name: "ทดสอบชาไทย", basePrice: 3000 },
        { name: "ทดสอบชาเขียว", basePrice: 3100 },
        { name: "ทดสอบโกโก้", basePrice: 3500 },
        { name: "ทดสอบโกโก้ปั่น", basePrice: 4200 },
      ],
    });

    expect(response.status).toBe(201);
    const body = (await response.json()) as {
      menus: Array<{
        id: string;
        name: string;
        basePrice: number;
        isAvailable: boolean;
        normalizedTerm: string;
      }>;
    };

    expect(body.menus).toHaveLength(5);
    expect(body.menus).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          name: "ทดสอบชา",
          basePrice: 2500,
          isAvailable: true,
          normalizedTerm: "ทดสอบชา",
        }),
        expect.objectContaining({
          name: "ทดสอบโกโก้ปั่น",
          basePrice: 4200,
          isAvailable: true,
          normalizedTerm: "ทดสอบโกโก้ปั่น",
        }),
      ]),
    );

    expect(await countTestTerms()).toBe(5);
  });

  it("ข้อความถัดไปจับเมนูที่ยาวที่สุด ไม่ใช่เมนูที่สั้นกว่าซึ่งมีคำซ้ำ", async () => {
    const signed = await signedInUser("super_admin");

    const created = await postMenus(signed.jar, {
      menus: [
        { name: "ทดสอบชา", basePrice: 2500 },
        { name: "ทดสอบชาไทย", basePrice: 3000 },
        { name: "ทดสอบชาเขียว", basePrice: 3100 },
        { name: "ทดสอบโกโก้", basePrice: 3500 },
        { name: "ทดสอบโกโก้ปั่น", basePrice: 4200 },
      ],
    });
    expect(created.status).toBe(201);

    const dictionary = await loadMatchDictionary(createAdminClient());

    const longest = suggestItems(dictionary, "ทดสอบโกโก้ปั่น 2 แก้ว");
    expect(longest.items).toHaveLength(1);
    expect(longest.items[0]).toMatchObject({
      name: "ทดสอบโกโก้ปั่น",
      quantity: 2,
      unitPrice: 4200,
    });

    const green = suggestItems(dictionary, "ทดสอบชาเขียว 1 แก้ว");
    expect(green.items).toHaveLength(1);
    expect(green.items[0]).toMatchObject({
      name: "ทดสอบชาเขียว",
      quantity: 1,
      unitPrice: 3100,
    });

    const tea = suggestItems(dictionary, "ทดสอบชา 2 แก้ว");
    expect(tea.items).toHaveLength(1);
    expect(tea.items[0]).toMatchObject({
      name: "ทดสอบชา",
      quantity: 2,
      unitPrice: 2500,
    });
  });

  it("ไม่ใส่ basePrice ได้ ใช้ 0 และเปิดขายเป็นค่าเริ่มต้น", async () => {
    const signed = await signedInUser("super_admin");

    const response = await postMenus(signed.jar, {
      menus: [{ name: "ทดสอบค่าเริ่มต้น" }],
    });

    expect(response.status).toBe(201);
    const body = (await response.json()) as {
      menus: Array<{
        basePrice: number;
        isAvailable: boolean;
        normalizedTerm: string;
      }>;
    };
    expect(body.menus[0]).toMatchObject({
      basePrice: 0,
      isAvailable: true,
      normalizedTerm: "ทดสอบค่าเริ่มต้น",
    });
  });

  it("รับ body เป็น array ตรง ๆ ได้", async () => {
    const signed = await signedInUser("super_admin");

    const response = await postMenus(signed.jar, [
      { name: "ทดสอบอาร์เรย์", basePrice: 1200 },
    ]);

    expect(response.status).toBe(201);
    const body = (await response.json()) as { menus: { name: string }[] };
    expect(body.menus[0].name).toBe("ทดสอบอาร์เรย์");
  });
});

describe("POST /api/menus คำซ้ำ", () => {
  it("ปฏิเสธชื่อที่ normalize แล้วซ้ำกับเมนูเดิม", async () => {
    const signed = await signedInUser("super_admin");

    for (const name of ["ชาไทย", "ชา ไทย", "ชา  ไทย"]) {
      const response = await postMenus(signed.jar, {
        menus: [{ name, basePrice: 3000 }],
      });

      expect(response.status).toBe(409);
      expect(await response.json()).toMatchObject({
        error: { code: "duplicate_term" },
      });
    }
  });

  it("ปฏิเสธชื่อที่ซ้ำกับค่าตัวเลือกเดิม", async () => {
    const signed = await signedInUser("super_admin");

    const response = await postMenus(signed.jar, {
      menus: [{ name: "ปั่น", basePrice: 500 }],
    });

    expect(response.status).toBe(409);
    expect(await response.json()).toMatchObject({
      error: { code: "duplicate_term" },
    });
  });

  it("ปฏิเสธคำซ้ำภายในคำขอเดียวและไม่เขียนข้อมูลลงฐานข้อมูล", async () => {
    const signed = await signedInUser("super_admin");

    const response = await postMenus(signed.jar, {
      menus: [{ name: "ทดสอบซ้ำ" }, { name: "ทดสอบ ซ้ำ" }],
    });

    expect(response.status).toBe(409);
    expect(await countTestTerms()).toBe(0);
  });

  it("ถ้ามีคำซ้ำปนอยู่ทั้งชุดจะไม่ถูกเขียนบางส่วน", async () => {
    const signed = await signedInUser("super_admin");

    const response = await postMenus(signed.jar, {
      menus: [{ name: "ทดสอบใหม่" }, { name: "ชาไทย" }],
    });

    expect(response.status).toBe(409);

    const [row] = await sql<{ count: number }[]>`
      select count(*)::int as count
      from public.menus
      where name = 'ทดสอบใหม่'
    `;
    expect(row.count).toBe(0);
  });
});

describe("POST /api/menus validation", () => {
  it("ตอบ 422 เมื่อ body หรือรายการไม่ถูกต้อง", async () => {
    const signed = await signedInUser("super_admin");

    const invalidBodies: unknown[] = [
      {},
      { menus: [] },
      { menus: "not-an-array" },
      { menus: [null] },
      { menus: [{ name: "   " }] },
      { menus: [{ name: "ครับ" }] },
      { menus: [{ name: "ทดสอบ", basePrice: -1 }] },
      { menus: [{ name: "ทดสอบ", basePrice: 1.5 }] },
      { menus: [{ name: "ทดสอบ", isAvailable: "yes" }] },
      {
        menus: Array.from({ length: 101 }, (_, index) => ({
          name: `ทดสอบ${index}`,
        })),
      },
    ];

    for (const body of invalidBodies) {
      const response = await postMenus(signed.jar, body);
      expect(response.status).toBe(422);
      expect(await response.json()).toMatchObject({
        error: { code: "invalid_menu" },
      });
    }
  });

  it("ตอบ 422 เมื่อ body ไม่ใช่ JSON", async () => {
    const signed = await signedInUser("super_admin");
    cookieState.store = signed.jar;
    const { POST } = await import("@/app/api/menus/route");

    const response = await POST(
      new NextRequest("http://localhost/api/menus", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: "{not-json",
      }),
    );

    expect(response.status).toBe(422);
    expect(await response.json()).toMatchObject({
      error: { code: "invalid_body" },
    });
  });
});
