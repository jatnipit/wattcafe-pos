#!/usr/bin/env node
/**
 * สร้างหรือกู้คืนบัญชี Super Admin / Staff บน Supabase local
 *
 * `npm test` และ `npm run db:reset` ล้างตาราง public.users และ auth.users
 * ของ local ทุกครั้ง สคริปต์นี้จึงถูกเรียกต่อท้ายแบบ `--optional` เพื่อให้
 * บัญชีสำหรับพัฒนาและล็อกอินกลับมาหลังรันคำสั่งเหล่านั้น
 *
 * รูปแบบ:
 *   npm run db:seed:dev-users
 *   npm run db:seed:dev-users -- --super-admin owner@example.com
 *   npm run db:seed:dev-users -- --staff a@example.com --staff b@example.com
 *
 * ค่าเริ่มต้นอ่านจาก env:
 *   SUPER_ADMIN_EMAIL   อีเมลเจ้าของร้าน (บัญชีเดียว)
 *   DEV_STAFF_EMAILS    รายชื่อ Staff คั่นด้วย comma
 *
 * ตัวเลือก:
 *   --optional      ข้ามแบบไม่ error เมื่อยังไม่ตั้งค่า env หรือไม่ได้อยู่บน local
 *   --allow-remote  ยอมให้เขียนฐานข้อมูลที่ไม่ใช่ local (ใช้ด้วยความระมัดระวัง)
 *
 * ชื่อที่แสดงเริ่มจากส่วนก่อน @ แล้วแก้ภายหลังได้ที่หน้า /admin
 */

import {
  createAdminClient,
  displayNameFromEmail,
  ensureAppUser,
  ensureAuthUser,
  isLocalSupabaseUrl,
  isValidEmail,
  maskEmail,
  normalizeEmail,
} from "../lib/admin-users.mjs";

const USAGE = `ใช้: npm run db:seed:dev-users -- [options]

สร้าง/กู้คืนบัญชี Super Admin และ Staff บน Supabase local (idempotent)

  --super-admin <email>  ระบุ Super Admin (มีได้บัญชีเดียว)
  --staff <email>        เพิ่ม Staff (ระบุซ้ำได้)
  --optional             ข้ามแบบไม่ error เมื่อยังไม่ตั้งค่า env/ไม่ได้อยู่บน local
  --allow-remote         ยอมเขียนฐานข้อมูลที่ไม่ใช่ local
  --help                 แสดงข้อความนี้

ถ้าไม่ส่ง flag จะอ่านจาก env:
  SUPER_ADMIN_EMAIL=owner@example.com
  DEV_STAFF_EMAILS=staff1@example.com,staff2@example.com

ถ้าส่ง flag อย่างน้อยหนึ่งตัว จะใช้เฉพาะบัญชีที่ระบุ ไม่รวม env`;

function fail(message) {
  console.error(`\n✖ ${message}\n`);
  process.exit(1);
}

function skip(message) {
  console.log(`• ข้าม seed บัญชี dev: ${message}`);
  process.exit(0);
}

function parseArgs(argv) {
  const options = { optional: false, allowRemote: false, help: false };
  const accounts = [];

  for (let index = 0; index < argv.length; index += 1) {
    const arg = argv[index];

    if (arg === "--optional") {
      options.optional = true;
    } else if (arg === "--allow-remote") {
      options.allowRemote = true;
    } else if (arg === "--help" || arg === "-h") {
      options.help = true;
    } else if (arg === "--super-admin" || arg === "--staff") {
      const email = argv[index + 1];
      if (!email || email.startsWith("--")) {
        fail(`${arg} ต้องตามด้วยอีเมล\n\n${USAGE}`);
      }
      accounts.push({
        email,
        role: arg === "--super-admin" ? "super_admin" : "staff",
      });
      index += 1;
    } else {
      fail(`ไม่รู้จักตัวเลือก: ${arg}\n\n${USAGE}`);
    }
  }

  return { options, accounts };
}

/** กันอีเมลซ้ำ โดยให้ Super Admin ชนะเมื่ออีเมลเดียวกันถูกระบุทั้งสองบทบาท */
function dedupeAccounts(accounts) {
  const byEmail = new Map();

  for (const account of accounts) {
    const email = normalizeEmail(account.email);
    const previous = byEmail.get(email);
    if (previous?.role === "super_admin") continue;
    byEmail.set(email, { email, role: account.role });
  }

  return [...byEmail.values()];
}

/**
 * อ่านบัญชีจาก flag ถ้ามีอย่างน้อยหนึ่งตัว มิฉะนั้นอ่านจาก env
 *
 * แยกขาดจากกันเพื่อให้การกู้คืนเฉพาะกิจไม่สร้างบัญชีอื่นที่ค้างใน env โดยไม่ตั้งใจ
 */
function collectAccounts(argumentAccounts) {
  if (argumentAccounts.length > 0) return dedupeAccounts(argumentAccounts);

  const fromEnv = [];

  if (normalizeEmail(process.env.SUPER_ADMIN_EMAIL)) {
    fromEnv.push({
      email: process.env.SUPER_ADMIN_EMAIL,
      role: "super_admin",
    });
  }

  for (const email of String(process.env.DEV_STAFF_EMAILS ?? "").split(",")) {
    if (normalizeEmail(email)) fromEnv.push({ email, role: "staff" });
  }

  return dedupeAccounts(fromEnv);
}

function roleLabel(role) {
  return role === "super_admin" ? "Super Admin" : "Staff";
}

const { options, accounts: argumentAccounts } = parseArgs(
  process.argv.slice(2),
);

if (options.help) {
  console.log(USAGE);
  process.exit(0);
}

if (/^(1|true|yes)$/i.test(String(process.env.CI ?? ""))) {
  skip("CI=true (seed ไว้ใช้บนเครื่องเท่านั้น)");
}

const accounts = collectAccounts(argumentAccounts);

for (const account of accounts) {
  if (!isValidEmail(account.email)) {
    fail(`อีเมลไม่ถูกต้อง: ${maskEmail(account.email)}\n\n${USAGE}`);
  }
}

const superAdminCount = accounts.filter(
  (account) => account.role === "super_admin",
).length;

if (superAdminCount > 1) {
  fail(
    "มี Super Admin ได้เพียงบัญชีเดียว (GLOSSARY) — ตรวจ SUPER_ADMIN_EMAIL และ --super-admin",
  );
}

if (accounts.length === 0) {
  if (options.optional) {
    skip("ไม่พบบัญชี — ตั้ง SUPER_ADMIN_EMAIL หรือ DEV_STAFF_EMAILS ใน .env.local");
  }
  fail(
    `ไม่พบบัญชีให้ seed\n  ตั้ง SUPER_ADMIN_EMAIL / DEV_STAFF_EMAILS ใน .env.local\n  หรือส่ง --super-admin / --staff\n\n${USAGE}`,
  );
}

const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
const serviceRoleKey = process.env.SUPABASE_SERVICE_ROLE_KEY;

if (!url || !serviceRoleKey) {
  if (options.optional) {
    skip("ไม่พบ NEXT_PUBLIC_SUPABASE_URL หรือ SUPABASE_SERVICE_ROLE_KEY");
  }
  fail(
    "ไม่พบ NEXT_PUBLIC_SUPABASE_URL หรือ SUPABASE_SERVICE_ROLE_KEY\n" +
      "  ตรวจ .env.local ตาม docs/setup-checklist.md ข้อ 2",
  );
}

if (!isLocalSupabaseUrl(url) && !options.allowRemote) {
  const host = (() => {
    try {
      return new URL(url).host;
    } catch {
      return "(URL ไม่ถูกต้อง)";
    }
  })();

  if (options.optional) {
    skip(`ปลายทาง ${host} ไม่ใช่ Supabase local — ใช้ --allow-remote ถ้าตั้งใจ`);
  }
  fail(
    `ปลายทาง ${host} ไม่ใช่ Supabase local\n` +
      "  สคริปต์นี้สำหรับกู้คืนบัญชีระหว่างพัฒนาเท่านั้น\n" +
      "  ถ้าตั้งใจเขียน hosted ให้เพิ่ม --allow-remote",
  );
}

const supabase = createAdminClient(url, serviceRoleKey);

async function main() {
  for (const account of accounts) {
    const { user, created: authCreated } = await ensureAuthUser(
      supabase,
      account.email,
    );

    const appUser = await ensureAppUser(supabase, {
      authUserId: user.id,
      authUserCreated: authCreated,
      email: account.email,
      displayName: displayNameFromEmail(account.email),
      role: account.role,
    });

    const state = appUser.created ? "สร้างใหม่" : "อัปเดต";
    console.log(
      `✔ ${roleLabel(appUser.role)} ${maskEmail(account.email)} (${state})`,
    );

    if (appUser.keptSuperAdmin) {
      console.log("  • คงบทบาท Super Admin เดิมไว้ ไม่ลดเป็น Staff");
    }

    if (!authCreated && !appUser.created) {
      console.log("  • บัญชีเดิมพร้อมใช้งาน ไม่มีการสร้างซ้ำ");
    }
  }

  console.log(`\n✔ seed บัญชี dev เสร็จ ${accounts.length} บัญชี\n`);
}

main().catch((error) => {
  fail(error instanceof Error ? error.message : String(error));
});
