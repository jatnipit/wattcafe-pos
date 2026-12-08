/**
 * ตัวช่วยสร้าง/กู้คืนบัญชีร้านด้วย service_role
 *
 * ใช้ร่วมกันระหว่าง scripts/grant-super-admin.mjs (production) และ
 * scripts/dev/seed-dev-users.mjs (local) เพื่อให้ตรรกะ auth user + public.users
 * อยู่ที่เดียว — สคริปต์ทั้งสองเป็น idempotent รันซ้ำได้
 *
 * ใช้ service_role เท่านั้น (ห้ามรันในเบราว์เซอร์)
 *
 * หมายเหตุ: normalizeEmail / isValidEmail ตั้งใจเขียนซ้ำจาก src/auth/users.ts
 * เพราะไฟล์นั้นเป็น TypeScript ที่ฝั่งแอปใช้ ส่วนสคริปต์รันด้วย Node ตรง ๆ
 */

import { createClient } from "@supabase/supabase-js";

const ROLES = new Set(["staff", "super_admin"]);
const PAGE_SIZE = 1000;
const MAX_PAGES = 20;

export function normalizeEmail(value) {
  return String(value ?? "").trim().toLowerCase();
}

export function isValidEmail(value) {
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value) && value.length <= 320;
}

/** ชื่อที่แสดงเริ่มจากส่วนก่อน @ แล้วค่อยแก้ในหน้า /admin */
export function displayNameFromEmail(email) {
  const prefix = normalizeEmail(email).split("@")[0]?.trim() ?? "";
  return prefix.length > 0 ? prefix : "Staff";
}

/** อีเมลใน log — ไม่พิมพ์อีเมลเต็มบนหน้าจอ/CI */
export function maskEmail(email) {
  const normalized = normalizeEmail(email);
  const at = normalized.indexOf("@");
  if (at <= 0) return "***";
  return `${normalized[0]}***${normalized.slice(at)}`;
}

/**
 * กันการเผลอชี้ hosted ด้วยสคริปต์ seed
 *
 * รับเฉพาะ host ของ Supabase local ที่ `npx supabase status` ใช้
 */
export function isLocalSupabaseUrl(url) {
  try {
    const { hostname } = new URL(url);
    return (
      hostname === "127.0.0.1" ||
      hostname === "localhost" ||
      hostname === "[::1]"
    );
  } catch {
    return false;
  }
}

export function createAdminClient(url, serviceRoleKey) {
  return createClient(url, serviceRoleKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
}

export async function findAuthUserByEmail(supabase, target) {
  const email = normalizeEmail(target);

  for (let page = 1; page <= MAX_PAGES; page += 1) {
    const { data, error } = await supabase.auth.admin.listUsers({
      page,
      perPage: PAGE_SIZE,
    });

    if (error) throw error;

    const found = data.users.find(
      (user) => normalizeEmail(user.email) === email,
    );
    if (found) return found;
    if (data.users.length < PAGE_SIZE) return null;
  }

  return null;
}

/** คืน auth user เดิมหรือสร้างใหม่ แล้วบอกว่าเพิ่งสร้างหรือไม่ */
export async function ensureAuthUser(supabase, target) {
  const email = normalizeEmail(target);
  const existing = await findAuthUserByEmail(supabase, email);
  if (existing) return { user: existing, created: false };

  const { data, error } = await supabase.auth.admin.createUser({
    email,
    email_confirm: true,
  });

  if (error) {
    throw new Error(`สร้างบัญชี Supabase Auth ไม่สำเร็จ: ${error.message}`);
  }

  return { user: data.user, created: true };
}

/**
 * สร้างหรืออัปเดตแถวใน public.users ให้ตรงกับ auth user
 *
 * - ผูก supabase_user_id ใหม่เสมอ (auth user ถูกสร้างใหม่หลัง db reset ได้)
 * - เปิดใช้งานบัญชี (status = active) เพื่อให้ล็อกอินได้ทันที
 * - ไม่ลดบทบาท super_admin เดิมลงเป็น staff โดยไม่ตั้งใจ
 * - ค่าเริ่มต้นไม่เขียนทับ display_name เดิม เพื่อไม่ให้ชื่อที่แก้ใน /admin หาย
 *   ตอน seed รันซ้ำหลัง `npm test`
 * - ถ้าเพิ่งสร้าง auth user แล้วเขียน public.users ไม่สำเร็จ จะลบ auth user
 *   ที่ไม่มีแถวค้างอยู่ (แบบเดียวกับ src/auth/users.ts)
 */
export async function ensureAppUser(
  supabase,
  {
    authUserId,
    authUserCreated = false,
    email,
    displayName,
    role,
    updateDisplayName = false,
  },
) {
  const normalized = normalizeEmail(email);

  if (!ROLES.has(role)) {
    throw new Error(`บทบาทไม่ถูกต้อง: ${role}`);
  }

  try {
    const { data: existing, error: readError } = await supabase
      .from("users")
      .select("id, role, display_name")
      .eq("email", normalized)
      .maybeSingle();

    if (readError) throw readError;

    if (existing) {
      const keepSuperAdmin =
        existing.role === "super_admin" && role !== "super_admin";
      const nextRole = keepSuperAdmin ? "super_admin" : role;

      const patch = {
        supabase_user_id: authUserId,
        role: nextRole,
        status: "active",
        updated_at: new Date().toISOString(),
      };

      if (updateDisplayName || !String(existing.display_name ?? "").trim()) {
        patch.display_name = displayName;
      }

      const { error } = await supabase
        .from("users")
        .update(patch)
        .eq("id", existing.id);

      if (error) throw error;

      return {
        created: false,
        role: nextRole,
        keptSuperAdmin: keepSuperAdmin,
      };
    }

    const { error } = await supabase.from("users").insert({
      supabase_user_id: authUserId,
      email: normalized,
      display_name: displayName,
      role,
      status: "active",
    });

    if (error) throw error;

    return { created: true, role, keptSuperAdmin: false };
  } catch (error) {
    if (authUserCreated) {
      const { error: cleanupError } =
        await supabase.auth.admin.deleteUser(authUserId);

      if (cleanupError) {
        console.error(
          "ลบบัญชี auth ที่สร้างแต่ผูกกับ public.users ไม่สำเร็จ",
          cleanupError.message,
        );
      }
    }

    throw error;
  }
}
