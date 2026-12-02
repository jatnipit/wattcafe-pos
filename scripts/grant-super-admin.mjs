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

import { createClient } from "@supabase/supabase-js";

const USAGE =
  "ใช้: npm run auth:grant-super-admin -- <email> [display name]";

function normalizeEmail(value) {
  return String(value ?? "").trim().toLowerCase();
}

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
  process.argv[3] ?? email.split("@")[0] ?? "Super Admin",
).trim();

if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
  fail(`${USAGE}\n  อีเมลที่ได้: ${email || "(ว่าง)"}`);
}

const supabase = createClient(url, serviceRoleKey, {
  auth: { persistSession: false, autoRefreshToken: false },
});

async function findAuthUserByEmail(target) {
  for (let page = 1; page <= 20; page += 1) {
    const { data, error } = await supabase.auth.admin.listUsers({
      page,
      perPage: 1000,
    });

    if (error) throw error;

    const found = data.users.find(
      (user) => normalizeEmail(user.email) === target,
    );
    if (found) return found;
    if (data.users.length < 1000) return null;
  }

  return null;
}

async function main() {
  let authUser = await findAuthUserByEmail(email);

  if (authUser) {
    console.log(`• พบบัญชี Supabase Auth แล้ว: ${email}`);
  } else {
    const { data, error } = await supabase.auth.admin.createUser({
      email,
      email_confirm: true,
    });

    if (error) {
      throw new Error(`สร้างบัญชี Supabase Auth ไม่สำเร็จ: ${error.message}`);
    }

    authUser = data.user;
    console.log(`• สร้างบัญชี Supabase Auth ใหม่: ${email}`);
  }

  const { data: existing, error: readError } = await supabase
    .from("users")
    .select("id")
    .eq("email", email)
    .maybeSingle();

  if (readError) throw readError;

  if (existing) {
    const { error } = await supabase
      .from("users")
      .update({
        supabase_user_id: authUser.id,
        display_name: displayName,
        role: "super_admin",
        status: "active",
        updated_at: new Date().toISOString(),
      })
      .eq("id", existing.id);

    if (error) throw error;
    console.log("• อัปเดตบัญชีเดิมเป็น Super Admin และเปิดใช้งานแล้ว");
  } else {
    const { error } = await supabase.from("users").insert({
      supabase_user_id: authUser.id,
      email,
      display_name: displayName,
      role: "super_admin",
      status: "active",
    });

    if (error) throw error;
    console.log("• สร้างบัญชี Super Admin ในฐานข้อมูลแอปแล้ว");
  }

  console.log(`\n✔ ${email} ล็อกอินด้วย Google ได้แล้ว\n`);
}

main().catch((error) => {
  fail(error instanceof Error ? error.message : String(error));
});
