#!/usr/bin/env node
/**
 * สร้างหรือกู้คืนบัญชี Super Admin
 *
 * ใช้ service_role key เท่านั้น (ห้ามรันในเบราว์เซอร์)
 *
 * รูปแบบ:
 *   npm run auth:grant-super-admin -- owner@example.com "ชื่อเจ้าของร้าน"
 *
 * ถ้าไม่ส่งอีเมล จะใช้ SUPER_ADMIN_EMAIL จาก env
 * ถ้า auth user ยังไม่มี จะสร้างให้ (email_confirm = true, ไม่ส่งอีเมล)
 * แล้วผูก supabase_user_id ให้เลย จึงล็อกอิน Google ได้ทันที
 */

import {
  createAdminClient,
  displayNameFromEmail,
  ensureAppUser,
  ensureAuthUser,
  isValidEmail,
  normalizeEmail,
} from "./lib/admin-users.mjs";

const USAGE =
  "ใช้: npm run auth:grant-super-admin -- <email> [display name]";

function fail(message) {
  console.error(`\n✖ ${message}\n`);
  process.exit(1);
}

const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
const serviceRoleKey = process.env.SUPABASE_SERVICE_ROLE_KEY;

if (!url || !serviceRoleKey) {
  fail(
    "ไม่พบ NEXT_PUBLIC_SUPABASE_URL หรือ SUPABASE_SERVICE_ROLE_KEY\n" +
      "  รันด้วย: npm run auth:grant-super-admin -- owner@example.com\n" +
      "  หรือโหลด env ที่ต้องการ: node --env-file-if-exists=.env.hosted scripts/grant-super-admin.mjs owner@example.com",
  );
}

const email = normalizeEmail(
  process.argv[2] ?? process.env.SUPER_ADMIN_EMAIL ?? "",
);
const displayName = String(
  process.argv[3] ?? displayNameFromEmail(email),
).trim();

if (!isValidEmail(email)) {
  fail(`${USAGE}\n  อีเมลที่ได้: ${email || "(ว่าง)"}`);
}

const supabase = createAdminClient(url, serviceRoleKey);

async function main() {
  const { user: authUser, created } = await ensureAuthUser(supabase, email);

  console.log(
    created
      ? `• สร้างบัญชี Supabase Auth ใหม่: ${email}`
      : `• พบบัญชี Supabase Auth แล้ว: ${email}`,
  );

  const appUser = await ensureAppUser(supabase, {
    authUserId: authUser.id,
    authUserCreated: created,
    email,
    displayName,
    role: "super_admin",
    updateDisplayName: true,
  });

  console.log(
    appUser.created
      ? "• สร้างบัญชี Super Admin ในฐานข้อมูลแอปแล้ว"
      : "• อัปเดตบัญชีเดิมเป็น Super Admin และเปิดใช้งานแล้ว",
  );

  console.log(`\n✔ ${email} ล็อกอินด้วย Google ได้แล้ว\n`);
}

main().catch((error) => {
  fail(error instanceof Error ? error.message : String(error));
});
