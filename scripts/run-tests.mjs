#!/usr/bin/env node
/**
 * รันชุดเทสต์แบบเต็ม แล้ว seed บัญชี dev กลับให้เสมอ
 *
 * `npm test` เดิมใช้ `&&` ต่อคำสั่ง ทำให้ถ้า vitest ล้มกลางทาง (ซึ่งพบบ่อย
 * ระหว่างพัฒนา) ขั้น seed จะไม่ถูกเรียก และบัญชี local ที่ถูก truncate ระหว่าง
 * เทสต์จะหายไป ตัวรันนี้จึงเรียก seed ต่อท้ายไม่ว่าเทสต์จะผ่านหรือไม่
 * แต่ยังคืน exit code ของ vitest ให้ CI เห็นผลล้มตามจริง
 */

import { spawnSync } from "node:child_process";

function run(command) {
  const result = spawnSync(command, {
    stdio: "inherit",
    shell: true,
    env: process.env,
  });

  if (result.error) throw result.error;
  return result.status ?? 1;
}

const setup = run("supabase start && supabase db reset --local");
if (setup !== 0) process.exit(setup);

const testStatus = run("vitest run");
const seedStatus = run("npm run db:seed:dev-users -- --optional");

// ให้ผลเทสต์มาก่อน: seed ล้มไม่ควรกลบว่าเทสต์ล้ม
process.exit(testStatus !== 0 ? testStatus : seedStatus);
