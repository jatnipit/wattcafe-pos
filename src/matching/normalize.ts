/**
 * Normalize ข้อความภาษาไทยก่อนจับคำ
 *
 * กติกา (FR-011):
 * - แปลงเลขไทยเป็นเลขอารบิก
 * - ไม่สนตัวพิมพ์ (ภาษาอังกฤษ)
 * - ตัดช่องว่างส่วนเกิน ภาษาไทยไม่ใช้ช่องว่างแยกคำ จึงตัดออกทั้งหมด
 * - ตัดคำลงท้าย ครับ/ค่ะ/นะ/จ้า ที่ท้ายข้อความ
 *
 * รูปที่คืนต้องเป็น idempotent: normalize(normalize(x)) === normalize(x)
 * เพราะทั้งข้อความและคำในพจนานุกรมผ่านฟังก์ชันเดียวกัน
 */

const THAI_DIGITS = "๐๑๒๓๔๕๖๗๘๙";

/** คำลงท้ายที่ตัดได้เมื่ออยู่ท้ายข้อความ เรียงจากยาวไปสั้น */
const POLITE_ENDINGS = [
  "ครับผม",
  "นะครับ",
  "นะคะ",
  "ครับ",
  "ค่ะ",
  "คะ",
  "นะ",
  "จ้า",
  "จ้ะ",
  "จ๋า",
  "เด้อ",
  "เนาะ",
];

export function normalizeText(input: string): string {
  let text = input.normalize("NFC").toLowerCase();

  text = text.replace(/[๐-๙]/g, (digit) =>
    String(THAI_DIGITS.indexOf(digit)),
  );

  // ตัดช่องว่างและเครื่องหมายวรรคตอนที่ไม่มีความหมายต่อการจับคำ
  text = text.replace(/[\s.,!?;:'"()[\]{}]/g, "");

  // ตัดคำลงท้ายซ้ำได้ เช่น "นะคะ" -> "นะ" -> ""
  let changed = true;
  while (changed) {
    changed = false;
    for (const ending of POLITE_ENDINGS) {
      if (text.endsWith(ending)) {
        text = text.slice(0, -ending.length);
        changed = true;
      }
    }
  }

  return text;
}
