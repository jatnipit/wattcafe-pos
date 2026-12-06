import type { SupabaseClient } from "@supabase/supabase-js";

/**
 * รอบล้างข้อมูลรายวัน (ADR-0007)
 *
 * งานล้างทำงานใน webhook แรกของแต่ละวันตามเวลา Asia/Bangkok ไม่ใช่ cron
 * ฟังก์ชันฐานข้อมูลเป็นผู้ตัดสินใจว่าวันนี้ล้างไปหรือยังผ่าน `purge_runs`
 * ฝั่งแอปเพียงเรียกใช้และไม่พยายามคำนวณวันเอง เพื่อให้ทุกทางเข้าใช้กติกาเดียว
 */

export type PurgeCounts = {
  messages: number;
  trashOrders: number;
  draftOrders: number;
  completedOrders: number;
};

export type PurgeResult = {
  /** true = วันนี้เคยล้างแล้ว webhook นี้จึงข้าม */
  skipped: boolean;
  dryRun: boolean;
  /** วันที่ตาม Asia/Bangkok รูปแบบ YYYY-MM-DD */
  purgeDate: string;
  /** จำนวนแถวที่เข้าเงื่อนไข แยกตามหมวด */
  counts: PurgeCounts;
  /** จำนวนแถวที่ลบจริง; dry-run เป็นศูนย์ทุกหมวด */
  deleted: PurgeCounts;
};

export type PurgeOptions = {
  /** ใช้ในเทสต์เพื่อกำหนดเวลาอ้างอิง; ค่าเริ่มต้นคือเวลาปัจจุบัน */
  now?: Date;
  /** true = รายงานจำนวนที่จะลบโดยไม่ลบและไม่บันทึก purge_runs */
  dryRun?: boolean;
};

/** เรียกฟังก์ชัน `run_daily_purge` ในฐานข้อมูล */
export async function runDailyPurge(
  client: SupabaseClient,
  options: PurgeOptions = {},
): Promise<PurgeResult> {
  const { data, error } = await client.rpc("run_daily_purge", {
    p_now: (options.now ?? new Date()).toISOString(),
    p_dry_run: options.dryRun ?? false,
  });

  if (error) throw error;
  if (typeof data !== "object" || data === null) {
    throw new Error("run_daily_purge returned no result");
  }

  return data as PurgeResult;
}
