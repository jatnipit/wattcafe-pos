/** รูปแบบเงินและสถานะที่ใช้ร่วมกันระหว่างกระดานกับหน้าจอแก้ไขออเดอร์ */

export const orderStatusLabels: Record<string, string> = {
  received: "รับแล้ว",
  delivering: "กำลังส่ง",
  delivered: "ส่งแล้ว",
  cancelled: "ยกเลิก",
};

export const paymentStatusLabels: Record<string, string> = {
  unpaid: "ยังไม่ชำระ",
  paid: "ชำระแล้ว",
};

/** ป้ายบอกว่าเวลาใต้ป้ายสถานะคือเวลาไหน (FR-043) */
export const orderStatusChangedLabels: Record<string, string> = {
  received: "รับเข้า",
  delivering: "เริ่มส่ง",
  delivered: "ส่งสำเร็จ",
  cancelled: "ยกเลิก",
};

export const paymentMethodLabels: Record<string, string> = {
  cash: "เงินสด",
  transfer: "โอน",
};

const moneyFormat = new Intl.NumberFormat("th-TH", {
  style: "currency",
  currency: "THB",
  minimumFractionDigits: 0,
  maximumFractionDigits: 2,
});

const clockFormat = new Intl.DateTimeFormat("th-TH", {
  timeZone: "Asia/Bangkok",
  hour: "2-digit",
  minute: "2-digit",
});

const dateFormat = new Intl.DateTimeFormat("th-TH", {
  timeZone: "Asia/Bangkok",
  day: "numeric",
  month: "short",
  year: "numeric",
});

/**
 * เวลาของนาฬิกาไทย (HH:mm)
 *
 * ใช้ร่วมกันระหว่างกระดานเว็บกับการ์ดในแชต เพื่อไม่ให้สองที่แสดงเวลาคนละรูปแบบ
 */
export function formatClockTime(value: string): string {
  return clockFormat.format(new Date(value));
}

/**
 * วันที่แบบไทย (วัน เดือนย่อ ปี พ.ศ.) ตามเขตเวลา Asia/Bangkok
 *
 * ใช้ต่อท้ายเวลาบนการ์ดในแชต เพื่อให้แยกออกได้เมื่อมีออเดอร์ค้างจากวันก่อน
 */
export function formatBangkokDate(value: string): string {
  return dateFormat.format(new Date(value));
}

/** เงินในฐานข้อมูลเป็นสตางค์ แสดงผลเป็นบาท */
export function formatMoney(satang: number): string {
  return moneyFormat.format(satang / 100);
}

/** ค่าในช่องกรอกคิดเป็นบาท แต่ตัด .00 ท้ายออกให้อ่านง่าย */
export function formatSatangInput(satang: number | null): string {
  if (satang === null) return "";
  return (satang / 100)
    .toFixed(2)
    .replace(/\.00$/, "")
    .replace(/(\.\d)0$/, "$1");
}

/**
 * แปลงค่าที่ร้านพิมพ์ (บาท) เป็นสตางค์
 *
 * ค่าว่างหมายถึง "ยังไม่ตั้งราคา" ไม่ใช่ 0 เพราะ 0 คือของแถม
 */
export function parseBahtInput(value: string): number | null {
  const trimmed = value.trim();
  if (trimmed.length === 0) return null;

  const baht = Number(trimmed);
  if (!Number.isFinite(baht) || baht < 0) return null;

  return Math.round(baht * 100);
}

export function formatTimestamp(value: string): string {
  return new Intl.DateTimeFormat("th-TH", {
    timeZone: "Asia/Bangkok",
    day: "numeric",
    month: "short",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
  }).format(new Date(value));
}
