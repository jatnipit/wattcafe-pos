/**
 * เวลาของถังขยะ
 *
 * การล้างจริงเป็นงานของ ticket 12: webhook แรกของแต่ละวัน (Asia/Bangkok)
 * ลบใบที่ `deleted_at` ก่อนเริ่มวันนั้น ใบที่เพิ่งลบจึงยังกู้คืนได้จนถึง
 * webhook แรกของวันถัดไป ไม่ใช่หายตอนเที่ยงคืนเป๊ะ
 */

const BANGKOK_OFFSET_MS = 7 * 60 * 60 * 1000;
const DAY_MS = 24 * 60 * 60 * 1000;

function toDate(value: string | Date): Date {
  return value instanceof Date ? value : new Date(value);
}

/** เที่ยงคืนตามเวลาไทยของวันที่ระบุ (คืนเป็น Date ใน UTC) */
export function startOfBangkokDay(at: string | Date): Date {
  const bangkok = new Date(toDate(at).getTime() + BANGKOK_OFFSET_MS);

  return new Date(
    Date.UTC(
      bangkok.getUTCFullYear(),
      bangkok.getUTCMonth(),
      bangkok.getUTCDate(),
    ) - BANGKOK_OFFSET_MS,
  );
}

/**
 * ใบที่ลบตอนนี้จะเริ่มมีสิทธิ์ถูกล้างในรอบล้างของวันถัดไป
 * (หลังเที่ยงคืน แต่จะเกิดตอนมีข้อความแรกของวันนั้นเข้ามา)
 */
export function purgeEligibleAt(deletedAt: string | Date): Date {
  return new Date(startOfBangkokDay(deletedAt).getTime() + DAY_MS);
}

/** เงื่อนไขเดียวกับที่ ticket 12 ใช้ตัดสินว่าใบในถังขยะถูกล้างได้หรือยัง */
export function isPurgeEligible(
  deletedAt: string | Date,
  now: string | Date,
): boolean {
  return toDate(deletedAt).getTime() < startOfBangkokDay(now).getTime();
}

const purgeDateFormatter = new Intl.DateTimeFormat("th-TH", {
  timeZone: "Asia/Bangkok",
  day: "numeric",
  month: "short",
  year: "numeric",
});

/** ข้อความบอกว่าร้านกู้คืนได้ถึงเมื่อไร โดยไม่โกหกว่าเป็นเวลาที่แน่นอน */
export function formatPurgeEligibleAt(deletedAt: string | Date): string {
  return purgeDateFormatter.format(purgeEligibleAt(deletedAt));
}
