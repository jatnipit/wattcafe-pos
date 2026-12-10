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

const PREFIX = "ทดสอบแอดมิน";
const MISSING_ID = "11111111-1111-4111-8111-111111111111";

async function signedInUser(role: "staff" | "super_admin") {
  const account = await createAuthUser({});
  const { error } = await createAdminClient().from("users").insert({
    supabase_user_id: account.id,
    email: account.email,
    display_name: "ผู้ทดสอบจัดการเมนู",
    role,
    status: "active",
  });

  if (error) throw error;
  return signIn(account);
}

function makeRequest(
  url: string,
  method: string,
  body?: unknown,
): NextRequest {
  return new NextRequest(url, {
    method,
    headers:
      body === undefined
        ? undefined
        : { "content-type": "application/json" },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
}

async function getMenus(jar: CookieJar): Promise<Response> {
  cookieState.store = jar;
  const { GET } = await import("@/app/api/menus/route");
  return GET();
}

async function postMenus(jar: CookieJar, body: unknown): Promise<Response> {
  cookieState.store = jar;
  const { POST } = await import("@/app/api/menus/route");
  return POST(makeRequest("http://localhost/api/menus", "POST", body));
}

async function patchMenu(
  jar: CookieJar,
  id: string,
  body: unknown,
): Promise<Response> {
  cookieState.store = jar;
  const { PATCH } = await import("@/app/api/menus/[id]/route");
  return PATCH(makeRequest(`http://localhost/api/menus/${id}`, "PATCH", body), {
    params: Promise.resolve({ id }),
  });
}

async function deleteMenu(
  jar: CookieJar,
  id: string,
): Promise<Response> {
  cookieState.store = jar;
  const { DELETE } = await import("@/app/api/menus/[id]/route");
  return DELETE(makeRequest(`http://localhost/api/menus/${id}`, "DELETE"), {
    params: Promise.resolve({ id }),
  });
}

async function linkGroup(
  jar: CookieJar,
  menuId: string,
  body: unknown,
): Promise<Response> {
  cookieState.store = jar;
  const { POST } = await import("@/app/api/menus/[id]/option-groups/route");
  return POST(
    makeRequest(
      `http://localhost/api/menus/${menuId}/option-groups`,
      "POST",
      body,
    ),
    { params: Promise.resolve({ id: menuId }) },
  );
}

async function unlinkGroup(
  jar: CookieJar,
  menuId: string,
  groupId: string,
): Promise<Response> {
  cookieState.store = jar;
  const { DELETE } = await import(
    "@/app/api/menus/[id]/option-groups/[groupId]/route"
  );
  return DELETE(
    makeRequest(
      `http://localhost/api/menus/${menuId}/option-groups/${groupId}`,
      "DELETE",
    ),
    { params: Promise.resolve({ id: menuId, groupId }) },
  );
}

async function listGroups(jar: CookieJar): Promise<Response> {
  cookieState.store = jar;
  const { GET } = await import("@/app/api/option-groups/route");
  return GET();
}

async function createGroup(
  jar: CookieJar,
  body: unknown,
): Promise<Response> {
  cookieState.store = jar;
  const { POST } = await import("@/app/api/option-groups/route");
  return POST(makeRequest("http://localhost/api/option-groups", "POST", body));
}

async function patchGroup(
  jar: CookieJar,
  id: string,
  body: unknown,
): Promise<Response> {
  cookieState.store = jar;
  const { PATCH } = await import("@/app/api/option-groups/[id]/route");
  return PATCH(
    makeRequest(`http://localhost/api/option-groups/${id}`, "PATCH", body),
    { params: Promise.resolve({ id }) },
  );
}

async function deleteGroup(
  jar: CookieJar,
  id: string,
): Promise<Response> {
  cookieState.store = jar;
  const { DELETE } = await import("@/app/api/option-groups/[id]/route");
  return DELETE(
    makeRequest(`http://localhost/api/option-groups/${id}`, "DELETE"),
    { params: Promise.resolve({ id }) },
  );
}

async function createValue(
  jar: CookieJar,
  body: unknown,
): Promise<Response> {
  cookieState.store = jar;
  const { POST } = await import("@/app/api/option-values/route");
  return POST(makeRequest("http://localhost/api/option-values", "POST", body));
}

async function patchValue(
  jar: CookieJar,
  id: string,
  body: unknown,
): Promise<Response> {
  cookieState.store = jar;
  const { PATCH } = await import("@/app/api/option-values/[id]/route");
  return PATCH(
    makeRequest(`http://localhost/api/option-values/${id}`, "PATCH", body),
    { params: Promise.resolve({ id }) },
  );
}

async function deleteValue(
  jar: CookieJar,
  id: string,
): Promise<Response> {
  cookieState.store = jar;
  const { DELETE } = await import("@/app/api/option-values/[id]/route");
  return DELETE(
    makeRequest(`http://localhost/api/option-values/${id}`, "DELETE"),
    { params: Promise.resolve({ id }) },
  );
}

async function createTerm(
  jar: CookieJar,
  body: unknown,
): Promise<Response> {
  cookieState.store = jar;
  const { POST } = await import("@/app/api/priced-terms/route");
  return POST(makeRequest("http://localhost/api/priced-terms", "POST", body));
}

async function deleteTerm(
  jar: CookieJar,
  id: string,
): Promise<Response> {
  cookieState.store = jar;
  const { DELETE } = await import("@/app/api/priced-terms/[id]/route");
  return DELETE(
    makeRequest(`http://localhost/api/priced-terms/${id}`, "DELETE"),
    { params: Promise.resolve({ id }) },
  );
}

type CreatedMenu = {
  id: string;
  name: string;
  basePrice: number;
  isAvailable: boolean;
};

async function createMenu(
  jar: CookieJar,
  name: string,
  basePrice = 4000,
): Promise<CreatedMenu> {
  const response = await postMenus(jar, { menus: [{ name, basePrice }] });
  expect(response.status, await response.clone().text()).toBe(201);
  const body = (await response.json()) as { menus: CreatedMenu[] };
  return body.menus[0];
}

type CreatedGroup = {
  id: string;
  name: string;
  isRequired: boolean;
  minSelect: number;
  maxSelect: number;
};

async function createTestGroup(
  jar: CookieJar,
  name: string,
  options: Partial<{
    isRequired: boolean;
    minSelect: number;
    maxSelect: number;
  }> = {},
): Promise<CreatedGroup> {
  const response = await createGroup(jar, {
    name,
    isRequired: options.isRequired ?? false,
    minSelect: options.minSelect ?? 0,
    maxSelect: options.maxSelect ?? 1,
  });
  expect(response.status, await response.clone().text()).toBe(201);
  const body = (await response.json()) as { optionGroup: CreatedGroup };
  return body.optionGroup;
}

type CreatedValue = {
  id: string;
  optionGroupId: string;
  name: string;
  additionalPrice: number;
  isActive: boolean;
};

async function createTestValue(
  jar: CookieJar,
  optionGroupId: string,
  name: string,
  additionalPrice = 0,
): Promise<CreatedValue> {
  const response = await createValue(jar, {
    optionGroupId,
    name,
    additionalPrice,
  });
  expect(response.status, await response.clone().text()).toBe(201);
  const body = (await response.json()) as { optionValue: CreatedValue };
  return body.optionValue;
}

async function cleanupTestData(): Promise<void> {
  await sql`delete from public.menus where name like ${`${PREFIX}%`}`;
  await sql`delete from public.option_groups where name like ${`${PREFIX}%`}`;
  await sql`delete from public.priced_terms where term like ${`${PREFIX}%`}`;
}

async function insertOrderItemForMenu(
  menuId: string,
  name: string,
  unitPrice: number,
): Promise<string> {
  const [order] = await sql<{ id: string }[]>`
    insert into public.orders (order_number, status, source, last_message_at)
    values ('TESTADMIN-1', 'received', 'manual', now())
    returning id
  `;

  const [item] = await sql<{ id: string }[]>`
    insert into public.order_items (
      order_id, menu_id, name, quantity, unit_price
    )
    values (${order.id}, ${menuId}, ${name}, 1, ${unitPrice})
    returning id
  `;

  return item.id;
}

beforeEach(async () => {
  await resetData(sql);
  await cleanupTestData();
});

afterAll(async () => {
  await cleanupTestData();
  await deleteCreatedAuthUsers();
  await sql.end({ timeout: 5 });
});

describe("สิทธิ์ของ endpoint จัดการเมนู", () => {
  const protectedCalls: Array<{
    label: string;
    call: (jar: CookieJar) => Promise<Response>;
  }> = [
    { label: "GET /api/menus", call: getMenus },
    {
      label: "POST /api/menus",
      call: (jar) => postMenus(jar, { menus: [{ name: `${PREFIX}สิทธิ์` }] }),
    },
    {
      label: "PATCH /api/menus/:id",
      call: (jar) => patchMenu(jar, MISSING_ID, { name: `${PREFIX}สิทธิ์` }),
    },
    {
      label: "DELETE /api/menus/:id",
      call: (jar) => deleteMenu(jar, MISSING_ID),
    },
    {
      label: "POST /api/menus/:id/option-groups",
      call: (jar) => linkGroup(jar, MISSING_ID, { optionGroupId: MISSING_ID }),
    },
    {
      label: "DELETE /api/menus/:id/option-groups/:groupId",
      call: (jar) => unlinkGroup(jar, MISSING_ID, MISSING_ID),
    },
    { label: "GET /api/option-groups", call: listGroups },
    {
      label: "POST /api/option-groups",
      call: (jar) => createGroup(jar, { name: `${PREFIX}สิทธิ์` }),
    },
    {
      label: "PATCH /api/option-groups/:id",
      call: (jar) => patchGroup(jar, MISSING_ID, { name: `${PREFIX}สิทธิ์` }),
    },
    {
      label: "DELETE /api/option-groups/:id",
      call: (jar) => deleteGroup(jar, MISSING_ID),
    },
    {
      label: "POST /api/option-values",
      call: (jar) =>
        createValue(jar, {
          optionGroupId: MISSING_ID,
          name: `${PREFIX}สิทธิ์`,
        }),
    },
    {
      label: "PATCH /api/option-values/:id",
      call: (jar) => patchValue(jar, MISSING_ID, { name: `${PREFIX}สิทธิ์` }),
    },
    {
      label: "DELETE /api/option-values/:id",
      call: (jar) => deleteValue(jar, MISSING_ID),
    },
    {
      label: "POST /api/priced-terms",
      call: (jar) =>
        createTerm(jar, { term: `${PREFIX}สิทธิ์`, menuId: MISSING_ID }),
    },
    {
      label: "DELETE /api/priced-terms/:id",
      call: (jar) => deleteTerm(jar, MISSING_ID),
    },
  ];

  it("ตอบ 401 ทุก endpoint เมื่อยังไม่ได้ล็อกอิน", async () => {
    for (const entry of protectedCalls) {
      const response = await entry.call(new CookieJar());
      expect(response.status, entry.label).toBe(401);
      expect(await response.json(), entry.label).toMatchObject({
        error: { code: "unauthenticated" },
      });
    }
  });

  it("ตอบ 403 ทุก endpoint ให้ Staff", async () => {
    const staff = await signedInUser("staff");

    for (const entry of protectedCalls) {
      const response = await entry.call(staff.jar);
      expect(response.status, entry.label).toBe(403);
      expect(await response.json(), entry.label).toMatchObject({
        error: { code: "forbidden" },
      });
    }
  });
});

describe("เพิ่มเมนู กลุ่ม ค่า และคำเรียกแล้วจับคำได้ทันที", () => {
  it("เมนูใหม่ได้คำเรียกอัตโนมัติและข้อความถัดไปจับได้", async () => {
    const admin = await signedInUser("super_admin");

    const menu = await createMenu(admin.jar, `${PREFIX}อเมริกาโน่`, 3500);

    const dictionary = await loadMatchDictionary(createAdminClient());
    const result = suggestItems(
      dictionary,
      `${PREFIX}อเมริกาโน่ 2 แก้ว`,
    );

    expect(result.items).toHaveLength(1);
    expect(result.items[0]).toMatchObject({
      menuId: menu.id,
      name: `${PREFIX}อเมริกาโน่`,
      quantity: 2,
      unitPrice: 3500,
      options: [],
    });
  });

  it("ค่าตัวเลือกที่ผูกกับเมนูถูกจับต่อท้ายเมนูพร้อมราคาบวก", async () => {
    const admin = await signedInUser("super_admin");

    const menu = await createMenu(admin.jar, `${PREFIX}มัทฉะ`, 4000);
    const group = await createTestGroup(
      admin.jar,
      `${PREFIX}ระดับหวาน`,
      { isRequired: true, minSelect: 1, maxSelect: 1 },
    );
    const value = await createTestValue(
      admin.jar,
      group.id,
      `${PREFIX}หวานน้อย`,
      500,
    );

    const linkResponse = await linkGroup(admin.jar, menu.id, {
      optionGroupId: group.id,
    });
    expect(linkResponse.status, await linkResponse.clone().text()).toBe(201);

    const termResponse = await createTerm(admin.jar, {
      term: `${PREFIX}มัทฉะเย็น`,
      menuId: menu.id,
    });
    expect(termResponse.status, await termResponse.clone().text()).toBe(201);

    const dictionary = await loadMatchDictionary(createAdminClient());
    const result = suggestItems(
      dictionary,
      `${PREFIX}มัทฉะเย็น${PREFIX}หวานน้อย 1 แก้ว`,
    );

    expect(result.items).toHaveLength(1);
    expect(result.items[0]).toMatchObject({
      menuId: menu.id,
      name: `${PREFIX}มัทฉะ${PREFIX}หวานน้อย`,
      quantity: 1,
      unitPrice: 4500,
      options: [
        {
          optionValueId: value.id,
          name: `${PREFIX}หวานน้อย`,
          additionalPrice: 500,
        },
      ],
    });
  });

  it("GET /api/menus คืนเมนู กลุ่ม ค่า และคำเรียกครบในชุดเดียว", async () => {
    const admin = await signedInUser("super_admin");

    const menu = await createMenu(admin.jar, `${PREFIX}ลาเต้`, 4200);
    const group = await createTestGroup(admin.jar, `${PREFIX}ขนาด`);
    const value = await createTestValue(
      admin.jar,
      group.id,
      `${PREFIX}แก้วใหญ่`,
      1000,
    );
    await linkGroup(admin.jar, menu.id, { optionGroupId: group.id });

    const response = await getMenus(admin.jar);
    expect(response.status, await response.clone().text()).toBe(200);

    const data = (await response.json()) as {
      menus: Array<{
        id: string;
        name: string;
        terms: Array<{ id: string; term: string }>;
        optionGroupIds: string[];
      }>;
      optionGroups: Array<{
        id: string;
        name: string;
        values: Array<{ id: string; name: string; terms: unknown[] }>;
      }>;
    };

    const savedMenu = data.menus.find((item) => item.id === menu.id);
    expect(savedMenu).toBeDefined();
    expect(savedMenu?.terms.map((term) => term.term)).toContain(
      `${PREFIX}ลาเต้`,
    );
    expect(savedMenu?.optionGroupIds).toContain(group.id);

    const savedGroup = data.optionGroups.find((item) => item.id === group.id);
    expect(savedGroup).toBeDefined();
    const savedValue = savedGroup?.values.find(
      (item) => item.id === value.id,
    );
    expect(savedValue?.name).toBe(`${PREFIX}แก้วใหญ่`);
    expect(savedValue?.terms).toHaveLength(1);
  });
});

describe("คำเรียกซ้ำ", () => {
  it("ปฏิเสธคำที่ normalize แล้วซ้ำกับเมนูเดิม แม้ต่างช่องว่างหรือตัวพิมพ์", async () => {
    const admin = await signedInUser("super_admin");

    await createMenu(admin.jar, `${PREFIX}ดูปซ้ำ`);
    const other = await createMenu(admin.jar, `${PREFIX}ตัวที่สอง`);

    for (const term of [
      `${PREFIX} ดูปซ้ำ`,
      `${PREFIX}  ดูปซ้ำ`,
      `${PREFIX}ดูปซ้ำ `,
    ]) {
      const response = await createTerm(admin.jar, {
        term,
        menuId: other.id,
      });

      expect(response.status, term).toBe(409);
      expect(await response.json(), term).toMatchObject({
        error: { code: "duplicate_term" },
      });
    }

    await createMenu(admin.jar, `${PREFIX}Case`);
    const caseResponse = await postMenus(admin.jar, {
      menus: [{ name: `${PREFIX}case` }],
    });
    expect(caseResponse.status).toBe(409);
    expect(await caseResponse.json()).toMatchObject({
      error: { code: "duplicate_term" },
    });
  });

  it("ปฏิเสธชื่อค่าตัวเลือกที่ซ้ำกับเมนูหรือค่าตัวเลือกเดิม", async () => {
    const admin = await signedInUser("super_admin");

    await createMenu(admin.jar, `${PREFIX}ซ้ำกับค่า`);
    const group = await createTestGroup(admin.jar, `${PREFIX}กลุ่มซ้ำ`);
    await createTestValue(admin.jar, group.id, `${PREFIX}ค่าซ้ำเดิม`);

    const clashWithMenu = await createValue(admin.jar, {
      optionGroupId: group.id,
      name: `${PREFIX} ซ้ำกับค่า`,
    });
    expect(clashWithMenu.status).toBe(409);
    expect(await clashWithMenu.json()).toMatchObject({
      error: { code: "duplicate_term" },
    });

    const clashWithValue = await createValue(admin.jar, {
      optionGroupId: group.id,
      name: `${PREFIX} ค่าซ้ำเดิม`,
    });
    expect(clashWithValue.status).toBe(409);

    const [row] = await sql<{ count: number }[]>`
      select count(*)::int as count
      from public.option_values
      where name = ${`${PREFIX} ซ้ำกับค่า`}
    `;
    expect(row.count).toBe(0);
  });

  it("ปฏิเสธการเปลี่ยนชื่อให้ชนกับคำที่มีอยู่", async () => {
    const admin = await signedInUser("super_admin");

    await createMenu(admin.jar, `${PREFIX}ชื่อเดิม`);
    const second = await createMenu(admin.jar, `${PREFIX}ชื่อที่สอง`);

    const response = await patchMenu(admin.jar, second.id, {
      name: `${PREFIX} ชื่อเดิม`,
    });

    expect(response.status).toBe(409);
    expect(await response.json()).toMatchObject({
      error: { code: "duplicate_term" },
    });
  });
});

describe("เปลี่ยนชื่อเมนูและค่าตัวเลือก", () => {
  it("เปลี่ยนชื่อเมนูแล้วย้ายคำเรียกของชื่อเดิมตามไปด้วย", async () => {
    const admin = await signedInUser("super_admin");

    const menu = await createMenu(admin.jar, `${PREFIX}ชาเดิม`, 2500);

    const custom = await createTerm(admin.jar, {
      term: `${PREFIX}ชาพิเศษ`,
      menuId: menu.id,
    });
    expect(custom.status, await custom.clone().text()).toBe(201);

    const response = await patchMenu(admin.jar, menu.id, {
      name: `${PREFIX}ชาใหม่`,
    });
    expect(response.status, await response.clone().text()).toBe(200);
    const body = (await response.json()) as { menu: CreatedMenu };
    expect(body.menu.name).toBe(`${PREFIX}ชาใหม่`);

    const terms = await sql<{ term: string }[]>`
      select term
      from public.priced_terms
      where menu_id = ${menu.id}
      order by term
    `;
    expect(terms.map((row) => row.term).sort()).toEqual(
      [`${PREFIX}ชาใหม่`, `${PREFIX}ชาพิเศษ`].sort(),
    );

    const dictionary = await loadMatchDictionary(createAdminClient());
    expect(
      suggestItems(dictionary, `${PREFIX}ชาเดิม 1 แก้ว`).items,
    ).toHaveLength(0);
    expect(
      suggestItems(dictionary, `${PREFIX}ชาใหม่ 1 แก้ว`).items[0],
    ).toMatchObject({
      menuId: menu.id,
      name: `${PREFIX}ชาใหม่`,
      unitPrice: 2500,
    });
  });

  it("เปลี่ยนชื่อค่าตัวเลือกแล้วย้ายคำเรียกและอัปเดตราคาบวก", async () => {
    const admin = await signedInUser("super_admin");

    const group = await createTestGroup(admin.jar, `${PREFIX}หวาน`);
    const value = await createTestValue(
      admin.jar,
      group.id,
      `${PREFIX}หวานปกติ`,
      0,
    );

    const response = await patchValue(admin.jar, value.id, {
      name: `${PREFIX}หวานมาก`,
      additionalPrice: 700,
      isActive: true,
    });
    expect(response.status, await response.clone().text()).toBe(200);
    const body = (await response.json()) as { optionValue: CreatedValue };
    expect(body.optionValue).toMatchObject({
      name: `${PREFIX}หวานมาก`,
      additionalPrice: 700,
    });

    const terms = await sql<{ term: string }[]>`
      select term
      from public.priced_terms
      where option_value_id = ${value.id}
    `;
    expect(terms.map((row) => row.term)).toEqual([`${PREFIX}หวานมาก`]);

    const dictionary = await loadMatchDictionary(createAdminClient());
    const values = dictionary.optionValues.filter(
      (item) => item.optionGroupId === group.id,
    );
    expect(values.map((item) => item.name)).toEqual([`${PREFIX}หวานมาก`]);
  });
});

describe("ปิดและลบเมนู", () => {
  it("ปิดเมนูแล้วไม่ถูกจับในข้อความใหม่ แต่ออเดอร์เก่าไม่เปลี่ยน", async () => {
    const admin = await signedInUser("super_admin");

    const menu = await createMenu(admin.jar, `${PREFIX}ปิดชั่วคราว`, 3000);
    const itemId = await insertOrderItemForMenu(
      menu.id,
      `${PREFIX}ปิดชั่วคราว`,
      3000,
    );

    const before = await loadMatchDictionary(createAdminClient());
    expect(
      suggestItems(before, `${PREFIX}ปิดชั่วคราว 1 แก้ว`).items,
    ).toHaveLength(1);

    const response = await patchMenu(admin.jar, menu.id, {
      isAvailable: false,
    });
    expect(response.status).toBe(200);

    const after = await loadMatchDictionary(createAdminClient());
    expect(
      suggestItems(after, `${PREFIX}ปิดชั่วคราว 1 แก้ว`).items,
    ).toHaveLength(0);

    const [item] = await sql<
      { name: string; unit_price: number; menu_id: string | null }[]
    >`
      select name, unit_price, menu_id
      from public.order_items
      where id = ${itemId}
    `;
    expect(item).toMatchObject({
      name: `${PREFIX}ปิดชั่วคราว`,
      unit_price: 3000,
      menu_id: menu.id,
    });
  });

  it("ลบเมนูแล้วประวัติยังแสดงชื่อเดิมและ menu_id ถูกตั้งเป็น null", async () => {
    const admin = await signedInUser("super_admin");

    const menu = await createMenu(admin.jar, `${PREFIX}ลบได้`, 4500);
    const itemId = await insertOrderItemForMenu(
      menu.id,
      `${PREFIX}ลบได้`,
      4500,
    );

    const response = await deleteMenu(admin.jar, menu.id);
    expect(response.status, await response.clone().text()).toBe(200);

    const [item] = await sql<
      { name: string; unit_price: number; menu_id: string | null }[]
    >`
      select name, unit_price, menu_id
      from public.order_items
      where id = ${itemId}
    `;
    expect(item).toMatchObject({
      name: `${PREFIX}ลบได้`,
      unit_price: 4500,
      menu_id: null,
    });

    const [menuRow] = await sql<{ count: number }[]>`
      select count(*)::int as count
      from public.menus
      where id = ${menu.id}
    `;
    expect(menuRow.count).toBe(0);

    const [termRow] = await sql<{ count: number }[]>`
      select count(*)::int as count
      from public.priced_terms
      where menu_id = ${menu.id}
    `;
    expect(termRow.count).toBe(0);

    const again = await deleteMenu(admin.jar, menu.id);
    expect(again.status).toBe(404);
  });
});

describe("กลุ่มตัวเลือก: บังคับเลือกและช่วงจำนวน", () => {
  it("สร้างกลุ่มที่บังคับเลือกพร้อมช่วงจำนวนที่ถูกต้องได้", async () => {
    const admin = await signedInUser("super_admin");

    const response = await createGroup(admin.jar, {
      name: `${PREFIX}บังคับเลือก`,
      isRequired: true,
      minSelect: 1,
      maxSelect: 2,
    });

    expect(response.status, await response.clone().text()).toBe(201);
    const body = (await response.json()) as { optionGroup: CreatedGroup };
    expect(body.optionGroup).toMatchObject({
      name: `${PREFIX}บังคับเลือก`,
      isRequired: true,
      minSelect: 1,
      maxSelect: 2,
    });
  });

  it("ปฏิเสธกลุ่มที่บังคับเลือกแต่จำนวนขั้นต่ำเป็น 0", async () => {
    const admin = await signedInUser("super_admin");

    const response = await createGroup(admin.jar, {
      name: `${PREFIX}ผิดบังคับ`,
      isRequired: true,
      minSelect: 0,
      maxSelect: 1,
    });

    expect(response.status).toBe(422);
    expect(await response.json()).toMatchObject({
      error: { code: "invalid_menu_admin" },
    });
  });

  it("ปฏิเสธจำนวนสูงสุดที่น้อยกว่าขั้นต่ำและค่าที่ไม่ใช่จำนวนเต็ม", async () => {
    const admin = await signedInUser("super_admin");

    const invalidBodies: unknown[] = [
      {
        name: `${PREFIX}ผิดช่วง`,
        isRequired: false,
        minSelect: 3,
        maxSelect: 2,
      },
      {
        name: `${PREFIX}ผิดลบ`,
        isRequired: false,
        minSelect: -1,
        maxSelect: 1,
      },
      {
        name: `${PREFIX}ผิดเศษ`,
        isRequired: false,
        minSelect: 1.5,
        maxSelect: 2,
      },
      {
        name: `${PREFIX}ผิดเกิน`,
        isRequired: false,
        minSelect: 0,
        maxSelect: 21,
      },
      { name: "   " },
    ];

    for (const body of invalidBodies) {
      const response = await createGroup(admin.jar, body);
      expect(response.status).toBe(422);
      expect(await response.json()).toMatchObject({
        error: { code: "invalid_menu_admin" },
      });
    }
  });

  it("แก้กลุ่มให้ขัดกับกติกาถูกปฏิเสธและข้อมูลเดิมไม่เปลี่ยน", async () => {
    const admin = await signedInUser("super_admin");

    const group = await createTestGroup(admin.jar, `${PREFIX}แก้ไข`, {
      isRequired: false,
      minSelect: 1,
      maxSelect: 2,
    });

    const badRequired = await patchGroup(admin.jar, group.id, {
      isRequired: true,
      minSelect: 0,
    });
    expect(badRequired.status).toBe(422);
    expect(await badRequired.json()).toMatchObject({
      error: { code: "invalid_menu_admin" },
    });

    const badRange = await patchGroup(admin.jar, group.id, {
      minSelect: 2,
      maxSelect: 1,
    });
    expect(badRange.status).toBe(422);

    const [row] = await sql<
      {
        is_required: boolean;
        min_select: number;
        max_select: number;
      }[]
    >`
      select is_required, min_select, max_select
      from public.option_groups
      where id = ${group.id}
    `;
    expect(row).toMatchObject({
      is_required: false,
      min_select: 1,
      max_select: 2,
    });
  });

  it("ฐานข้อมูลมี constraint กันกลุ่มบังคับเลือกที่ขั้นต่ำเป็น 0", async () => {
    await expect(sql`
      insert into public.option_groups (name, is_required, min_select, max_select)
      values (${`${PREFIX}ฐานข้อมูลผิด`}, true, 0, 1)
    `).rejects.toThrow(/option_groups_required_min_check/);
  });
});

describe("ผูกและเลิกผูกกลุ่มตัวเลือก", () => {
  it("ผูกแล้วข้อความจับค่าได้ เลิกผูกแล้วค่าไม่ติดกับเมนูอีก", async () => {
    const admin = await signedInUser("super_admin");

    const menu = await createMenu(admin.jar, `${PREFIX}ผูกกลุ่ม`, 3000);
    const group = await createTestGroup(admin.jar, `${PREFIX}ผูก`);
    await createTestValue(
      admin.jar,
      group.id,
      `${PREFIX}ผูกพิเศษ`,
      200,
    );

    const link = await linkGroup(admin.jar, menu.id, {
      optionGroupId: group.id,
    });
    expect(link.status, await link.clone().text()).toBe(201);

    let dictionary = await loadMatchDictionary(createAdminClient());
    expect(
      suggestItems(
        dictionary,
        `${PREFIX}ผูกกลุ่ม${PREFIX}ผูกพิเศษ`,
      ).items[0],
    ).toMatchObject({
      menuId: menu.id,
      options: [{ name: `${PREFIX}ผูกพิเศษ` }],
    });

    let data = (await (await getMenus(admin.jar)).json()) as {
      menus: Array<{ id: string; optionGroupIds: string[] }>;
    };
    expect(
      data.menus.find((item) => item.id === menu.id)?.optionGroupIds,
    ).toContain(group.id);

    const unlink = await unlinkGroup(admin.jar, menu.id, group.id);
    expect(unlink.status, await unlink.clone().text()).toBe(200);

    dictionary = await loadMatchDictionary(createAdminClient());
    expect(
      suggestItems(
        dictionary,
        `${PREFIX}ผูกกลุ่ม${PREFIX}ผูกพิเศษ`,
      ).items[0]?.options,
    ).toHaveLength(0);

    data = (await (await getMenus(admin.jar)).json()) as {
      menus: Array<{ id: string; optionGroupIds: string[] }>;
    };
    expect(
      data.menus.find((item) => item.id === menu.id)?.optionGroupIds,
    ).not.toContain(group.id);
  });
});

describe("validation และ 404", () => {
  it("ตอบ 422 เมื่อ body ไม่ใช่ JSON", async () => {
    const admin = await signedInUser("super_admin");
    cookieState.store = admin.jar;
    const { PATCH } = await import("@/app/api/menus/[id]/route");

    const response = await PATCH(
      new NextRequest(`http://localhost/api/menus/${MISSING_ID}`, {
        method: "PATCH",
        headers: { "content-type": "application/json" },
        body: "{not-json",
      }),
      { params: Promise.resolve({ id: MISSING_ID }) },
    );

    expect(response.status).toBe(422);
    expect(await response.json()).toMatchObject({
      error: { code: "invalid_body" },
    });
  });

  it("คำเรียกต้องผูกกับเมนูหรือค่าตัวเลือกอย่างใดอย่างหนึ่งเท่านั้น", async () => {
    const admin = await signedInUser("super_admin");
    const menu = await createMenu(admin.jar, `${PREFIX}ปลายทาง`);

    for (const body of [
      { term: `${PREFIX}ไร้ปลายทาง` },
      { term: `${PREFIX}สองปลายทาง`, menuId: menu.id, optionValueId: MISSING_ID },
    ]) {
      const response = await createTerm(admin.jar, body);
      expect(response.status).toBe(422);
      expect(await response.json()).toMatchObject({
        error: { code: "invalid_menu_admin" },
      });
    }
  });

  it("ตอบ 404 เมื่อไม่พบเมนู กลุ่ม หรือค่าตัวเลือก", async () => {
    const admin = await signedInUser("super_admin");

    const menu = await patchMenu(admin.jar, MISSING_ID, {
      name: `${PREFIX}ไม่มีจริง`,
    });
    expect(menu.status).toBe(404);

    const group = await patchGroup(admin.jar, MISSING_ID, {
      name: `${PREFIX}ไม่มีจริง`,
    });
    expect(group.status).toBe(404);

    const value = await patchValue(admin.jar, MISSING_ID, {
      name: `${PREFIX}ไม่มีจริง`,
    });
    expect(value.status).toBe(404);

    const created = await createValue(admin.jar, {
      optionGroupId: MISSING_ID,
      name: `${PREFIX}ไม่มีกลุ่ม`,
    });
    expect(created.status).toBe(404);
  });
});
