/**
 * ตรรกะล้วนของกระดานออเดอร์
 *
 * แยกออกมาเพื่อให้เทสต์ได้โดยไม่ต้องมีฐานข้อมูล: การแบ่งส่วนงานค้าง
 * การคำนวณขอบเขต "วันนี้" ตามเวลาไทย และข้อความเวลารอ
 */

/** เวลาไทยไม่มี daylight saving — ออฟเซตคงที่ +07:00 */
const BANGKOK_OFFSET_MS = 7 * 60 * 60 * 1000;
const DAY_MS = 24 * 60 * 60 * 1000;

/** จุดเริ่มต้นของวันตามเวลา Asia/Bangkok ที่ครอบ `now` */
export function bangkokDayStart(now: Date): Date {
  const shifted = now.getTime() + BANGKOK_OFFSET_MS;
  const shiftedStart = Math.floor(shifted / DAY_MS) * DAY_MS;
  return new Date(shiftedStart - BANGKOK_OFFSET_MS);
}

/**
 * ข้อความเวลารอแบบอ่านเร็ว: "ไม่ถึง 1 นาที", "26 นาที", "1 ชม. 12 นาที"
 *
 * ไม่ใช้ Intl.RelativeTimeFormat เพื่อให้ฝั่ง server กับ client ได้ผลเดียวกันเสมอ
 */
export function formatWaitingTime(now: Date, since: string): string {
  const startedAt = Date.parse(since);
  if (Number.isNaN(startedAt)) return "";

  const minutes = Math.max(
    0,
    Math.floor((now.getTime() - startedAt) / 60_000),
  );

  if (minutes < 1) return "ไม่ถึง 1 นาที";
  if (minutes < 60) return `${minutes} นาที`;

  const hours = Math.floor(minutes / 60);
  const rest = minutes % 60;

  return rest === 0 ? `${hours} ชม.` : `${hours} ชม. ${rest} นาที`;
}

/**
 * แท็บของกระดาน
 *
 * หนึ่งแท็บต่อหนึ่งกองงาน เพื่อให้จอเล็กเห็นงานที่ต้องลงมือได้โดยไม่ต้อง
 * เลื่อนผ่านการ์ดข้อความยาว ๆ ของอีกสถานะ
 */
export const BOARD_TABS = ["received", "delivering", "done"] as const;
export type BoardTab = (typeof BOARD_TABS)[number];

/**
 * อ่านค่า `?tab=` จาก URL
 *
 * ค่าไม่รู้จักหรือไม่มีให้กลับไปแท็บ "ต้องทำ" เพราะเป็นงานที่ต้องลงมือก่อน
 */
export function parseBoardTab(
  value: string | string[] | undefined,
): BoardTab {
  const raw = Array.isArray(value) ? value[0] : value;

  return raw === "delivering" || raw === "done" ? raw : "received";
}

type BoardGroupable = {
  status: string;
  createdAt: string;
};

/**
 * แบ่งใบที่ยังไม่จบเป็น "ต้องทำ" กับ "กำลังส่ง" แล้วเรียงเก่าสุดก่อน
 *
 * ใช้ createdAt ไม่ใช่ last_message_at เพราะเวลารอของลูกค้าเริ่มตอนสั่ง
 * ไม่ใช่ตอนพิมพ์ข้อความเพิ่ม
 */
export function groupBoardOrders<T extends BoardGroupable>(
  orders: readonly T[],
): { received: T[]; delivering: T[] } {
  const oldestFirst = (list: T[]) =>
    [...list].sort((a, b) => Date.parse(a.createdAt) - Date.parse(b.createdAt));

  return {
    received: oldestFirst(orders.filter((order) => order.status === "received")),
    delivering: oldestFirst(
      orders.filter((order) => order.status === "delivering"),
    ),
  };
}
