import { createServerClient, type CookieOptions } from "@supabase/ssr";
import { createClient, type SupabaseClient } from "@supabase/supabase-js";

const url = process.env.NEXT_PUBLIC_SUPABASE_URL as string;
const anonKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY as string;
const serviceRoleKey = process.env.SUPABASE_SERVICE_ROLE_KEY as string;

/** service_role: ใช้สร้าง auth user และเขียน public.users ตรง ๆ ในเทสต์ */
export function createAdminClient(): SupabaseClient {
  return createClient(url, serviceRoleKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
}

type StoredCookie = { value: string; options?: CookieOptions };

/**
 * ถุง cookie ที่เลียนแบบ `cookies()` ของ Next
 *
 * ใช้สองทาง: เป็นที่เก็บ cookie ของ `createServerClient` ตอนล็อกอิน
 * และเป็นค่าที่ mock ให้ `next/headers` คืนระหว่างเรียก route handler
 * จึงทดสอบเส้นทางจริง (อ่าน cookie → PostgREST → RLS) ได้โดยไม่ต้องมีเบราว์เซอร์
 */
export class CookieJar {
  private readonly items = new Map<string, StoredCookie>();

  getAll(): { name: string; value: string }[] {
    return [...this.items].map(([name, item]) => ({
      name,
      value: item.value,
    }));
  }

  set(name: string, value: string, options?: CookieOptions): void {
    this.items.set(name, { value, options });
  }

  delete(name: string): void {
    this.items.delete(name);
  }

  has(name: string): boolean {
    return this.items.has(name);
  }

  /** ค่าดิบของ cookie หนึ่งตัว ใช้ตรวจว่ามี auth cookie จริง */
  raw(name: string): string | undefined {
    return this.items.get(name)?.value;
  }

  names(): string[] {
    return [...this.items.keys()];
  }

  /** ค่า Cookie header สำหรับแนบไปกับ Request ในเทสต์ */
  toHeader(): string {
    return this.getAll()
      .map(({ name, value }) => `${name}=${value}`)
      .join("; ");
  }
}

/**
 * สร้างถุง cookie จาก header `Set-Cookie` ของ response
 * ใช้ตรวจว่า refresh เขียน cookie ใหม่ที่นำไปใช้ต่อได้จริง
 */
export function jarFromSetCookies(values: string[]): CookieJar {
  const jar = new CookieJar();

  for (const value of values) {
    const [pair] = value.split(";");
    const separator = pair.indexOf("=");
    if (separator < 0) continue;

    const name = pair.slice(0, separator);
    const cookieValue = pair.slice(separator + 1);
    // cookie ที่ถูกล้างมีค่าว่าง ข้ามไป
    if (!cookieValue) continue;

    jar.set(name, cookieValue);
  }

  return jar;
}

/**
 * ทำให้ session ในถุง cookie เหลืออายุไม่กี่วินาที
 *
 * ใช้ทดสอบเส้นทาง refresh ของ proxy โดยไม่ต้องรอจริงหนึ่งชั่วโมง
 * cookie ของ @supabase/ssr เก็บเป็น "base64-" + base64url(JSON ของ session)
 */
export function makeSessionExpiring(jar: CookieJar, secondsLeft = 30): void {
  const name = jar.names().find((item) => item.endsWith("-auth-token"));
  if (!name) throw new Error("ไม่พบ auth cookie ในถุง");

  if (jar.names().some((item) => item.startsWith(`${name}.`))) {
    throw new Error("auth cookie ถูกแบ่งเป็นหลาย chunk — ปรับ helper ก่อนใช้");
  }

  const raw = jar.raw(name) ?? "";
  if (!raw.startsWith("base64-")) {
    throw new Error("auth cookie ไม่ได้เข้ารหัสแบบ base64url");
  }

  const session = JSON.parse(
    Buffer.from(raw.slice("base64-".length), "base64url").toString("utf8"),
  ) as { expires_at?: number };

  session.expires_at = Math.floor(Date.now() / 1000) + secondsLeft;

  jar.set(
    name,
    `base64-${Buffer.from(JSON.stringify(session), "utf8").toString("base64url")}`,
  );
}

/**
 * client ที่ถือ session ผ่านถุง cookie เหมือนฝั่งเซิร์ฟเวอร์ของแอป
 * (anon key + JWT ของผู้ใช้ ไม่ใช่ service_role)
 */
export function createSessionClient(jar: CookieJar): SupabaseClient {
  return createServerClient(url, anonKey, {
    cookies: {
      getAll: () => jar.getAll(),
      setAll: (cookiesToSet) => {
        for (const { name, value, options } of cookiesToSet) {
          jar.set(name, value, options);
        }
      },
    },
  });
}

let emailCounter = 0;

/** อีเมลไม่ซ้ำต่อการรันหนึ่งครั้ง เพื่อไม่ชนกับ auth user ที่ค้างจากรอบก่อน */
export function uniqueEmail(prefix: string): string {
  emailCounter += 1;
  return `${prefix}.${Date.now()}.${emailCounter}@example.test`;
}

const createdAuthUserIds: string[] = [];

/**
 * สร้าง auth user ที่ยืนยันอีเมลแล้ว
 *
 * Google OAuth ทำในเทสต์ไม่ได้ จึงตั้งรหัสผ่านให้เฉพาะเทสต์แล้วล็อกอินด้วย
 * `signInWithPassword` — ได้ JWT จริงจาก GoTrue ที่มี claim ชุดเดียวกับ Google
 * (sub + email) ซึ่งเพียงพอต่อการทดสอบ claim_app_user()
 */
export async function createAuthUser(options: {
  email?: string;
  password?: string;
}): Promise<{ id: string; email: string; password: string }> {
  const email = options.email ?? uniqueEmail("user");
  const password = options.password ?? "test-password-123";

  const { data, error } = await createAdminClient().auth.admin.createUser({
    email,
    password,
    email_confirm: true,
  });

  if (error) throw error;

  createdAuthUserIds.push(data.user.id);
  return { id: data.user.id, email, password };
}

/** ลบ auth user ที่เทสต์สร้าง เพื่อไม่ให้ค้างในฐานข้อมูล local */
export async function deleteCreatedAuthUsers(): Promise<void> {
  const admin = createAdminClient();
  const targets = new Set(createdAuthUserIds.splice(0));

  // เก็บกวาดบัญชีที่ route handler สร้างเองด้วยอีเมล @example.test
  for (let page = 1; page <= 20; page += 1) {
    const { data, error } = await admin.auth.admin.listUsers({
      page,
      perPage: 1000,
    });

    if (error) {
      console.error("อ่านรายชื่อ auth user ไม่สำเร็จ", error.message);
      break;
    }

    for (const user of data.users) {
      if (user.email?.endsWith("@example.test")) targets.add(user.id);
    }

    if (data.users.length < 1000) break;
  }

  for (const id of targets) {
    const { error } = await admin.auth.admin.deleteUser(id);
    if (error && !/not found/i.test(error.message)) {
      console.error("ลบ auth user ของเทสต์ไม่สำเร็จ", id, error.message);
    }
  }
}

export type SignedIn = {
  jar: CookieJar;
  client: SupabaseClient;
  userId: string;
  email: string;
  accessToken: string;
  refreshToken: string;
};

/** ล็อกอินด้วยรหัสผ่านผ่าน cookie jar แล้วคืน client ที่มี session พร้อมใช้ */
export async function signIn(
  account: { email: string; password: string },
): Promise<SignedIn> {
  const jar = new CookieJar();
  const client = createSessionClient(jar);

  const { data, error } = await client.auth.signInWithPassword({
    email: account.email,
    password: account.password,
  });

  if (error) throw error;

  return {
    jar,
    client,
    userId: data.user.id,
    email: account.email,
    accessToken: data.session.access_token,
    refreshToken: data.session.refresh_token,
  };
}
