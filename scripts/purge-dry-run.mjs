#!/usr/bin/env node
/**
 * รายงานจำนวนแถวที่รอบล้างรายวันจะลบ แยกตามหมวด — ไม่ลบจริง
 *
 * ใช้ service_role key เท่านั้น (ห้ามรันในเบราว์เซอร์)
 *
 * รูปแบบ:
 *   npm run purge:dry-run
 *
 * รอบล้างจริงเกิดใน webhook แรกของแต่ละวัน (Asia/Bangkok) ตาม ADR-0007
 * สคริปต์นี้จึงเรียกฟังก์ชันเดียวกันในโหมด dry-run เพื่อไม่ให้แย่งสิทธิ์ล้างของวัน
 */

import { createClient } from "@supabase/supabase-js";

function fail(message) {
  console.error(`\n✖ ${message}\n`);
  process.exit(1);
}

const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
const serviceRoleKey = process.env.SUPABASE_SERVICE_ROLE_KEY;

if (!url || !serviceRoleKey) {
  fail(
    "ไม่พบ NEXT_PUBLIC_SUPABASE_URL หรือ SUPABASE_SERVICE_ROLE_KEY\n" +
      "  รันด้วย: npm run purge:dry-run\n" +
      "  หรือระบุ env เอง: node --env-file-if-exists=.env.hosted scripts/purge-dry-run.mjs",
  );
}

const supabase = createClient(url, serviceRoleKey, {
  auth: { persistSession: false, autoRefreshToken: false },
});

async function main() {
  const { data, error } = await supabase.rpc("run_daily_purge", {
    p_now: new Date().toISOString(),
    p_dry_run: true,
  });

  if (error) throw error;
  if (!data || typeof data !== "object") {
    throw new Error("run_daily_purge ไม่คืนผลลัพธ์");
  }

  const counts = data.counts ?? {};
  const total =
    Number(counts.messages ?? 0) +
    Number(counts.trashOrders ?? 0) +
    Number(counts.draftOrders ?? 0) +
    Number(counts.completedOrders ?? 0);

  console.log(`\nวันล้าง (Asia/Bangkok): ${data.purgeDate}`);
  console.log(`  ข้อความดิบครบ 45 วัน          : ${counts.messages ?? 0}`);
  console.log(`  ออเดอร์ในถังขยะก่อนวันนี้      : ${counts.trashOrders ?? 0}`);
  console.log(`  ออเดอร์ Draft ครบ 45 วัน       : ${counts.draftOrders ?? 0}`);
  console.log(`  ออเดอร์ส่งแล้ว/ยกเลิกครบ 1 ปี  : ${counts.completedOrders ?? 0}`);
  console.log(`  รวมแถวที่จะลบ                 : ${total}`);
  console.log("\nยังไม่ลบข้อมูลใด — รอบล้างจริงเกิดใน webhook แรกของวัน\n");
}

main().catch((error) => {
  fail(error instanceof Error ? error.message : String(error));
});
