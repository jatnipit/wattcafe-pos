/**
 * อ่านจำนวนจากข้อความที่ normalize แล้ว
 *
 * รองรับ (FR-013):
 * - `2`, `2 แก้ว`, `3 ถ้วย`, `4 ที่`
 * - `x2`, `X2`, `คูณ 2`
 * - `สอง`, `สองแก้ว`, เลขไทย `๒`
 *
 * ข้อความถูก normalize จนไม่มีช่องว่างแล้ว จึงไม่ต้องเผื่อช่องว่างใน pattern
 */

const UNIT_WORDS = [
  "แก้ว",
  "ถ้วย",
  "cup",
  "cups",
  "ที่",
  "อัน",
  "ชิ้น",
  "จาน",
  "กล่อง",
  "ขวด",
  "ห่อ",
  "ถุง",
];

/** คำนวนไทย 1-99 แบบพื้นฐานที่พบในข้อความสั่งเครื่องดื่ม */
const THAI_NUMBER_WORDS: Array<[string, number]> = [
  ["เก้าสิบเก้า", 99],
  ["เก้าสิบแปด", 98],
  ["เก้าสิบเจ็ด", 97],
  ["เก้าสิบหก", 96],
  ["เก้าสิบห้า", 95],
  ["เก้าสิบสี่", 94],
  ["เก้าสิบสาม", 93],
  ["เก้าสิบสอง", 92],
  ["เก้าสิบเอ็ด", 91],
  ["เก้าสิบ", 90],
  ["แปดสิบเก้า", 89],
  ["แปดสิบแปด", 88],
  ["แปดสิบเจ็ด", 87],
  ["แปดสิบหก", 86],
  ["แปดสิบห้า", 85],
  ["แปดสิบสี่", 84],
  ["แปดสิบสาม", 83],
  ["แปดสิบสอง", 82],
  ["แปดสิบเอ็ด", 81],
  ["แปดสิบ", 80],
  ["เจ็ดสิบเก้า", 79],
  ["เจ็ดสิบแปด", 78],
  ["เจ็ดสิบเจ็ด", 77],
  ["เจ็ดสิบหก", 76],
  ["เจ็ดสิบห้า", 75],
  ["เจ็ดสิบสี่", 74],
  ["เจ็ดสิบสาม", 73],
  ["เจ็ดสิบสอง", 72],
  ["เจ็ดสิบเอ็ด", 71],
  ["เจ็ดสิบ", 70],
  ["หกสิบเก้า", 69],
  ["หกสิบแปด", 68],
  ["หกสิบเจ็ด", 67],
  ["หกสิบหก", 66],
  ["หกสิบห้า", 65],
  ["หกสิบสี่", 64],
  ["หกสิบสาม", 63],
  ["หกสิบสอง", 62],
  ["หกสิบเอ็ด", 61],
  ["หกสิบ", 60],
  ["ห้าสิบเก้า", 59],
  ["ห้าสิบแปด", 58],
  ["ห้าสิบเจ็ด", 57],
  ["ห้าสิบหก", 56],
  ["ห้าสิบห้า", 55],
  ["ห้าสิบสี่", 54],
  ["ห้าสิบสาม", 53],
  ["ห้าสิบสอง", 52],
  ["ห้าสิบเอ็ด", 51],
  ["ห้าสิบ", 50],
  ["สี่สิบเก้า", 49],
  ["สี่สิบแปด", 48],
  ["สี่สิบเจ็ด", 47],
  ["สี่สิบหก", 46],
  ["สี่สิบห้า", 45],
  ["สี่สิบสี่", 44],
  ["สี่สิบสาม", 43],
  ["สี่สิบสอง", 42],
  ["สี่สิบเอ็ด", 41],
  ["สี่สิบ", 40],
  ["สามสิบเก้า", 39],
  ["สามสิบแปด", 38],
  ["สามสิบเจ็ด", 37],
  ["สามสิบหก", 36],
  ["สามสิบห้า", 35],
  ["สามสิบสี่", 34],
  ["สามสิบสาม", 33],
  ["สามสิบสอง", 32],
  ["สามสิบเอ็ด", 31],
  ["สามสิบ", 30],
  ["ยี่สิบเก้า", 29],
  ["ยี่สิบแปด", 28],
  ["ยี่สิบเจ็ด", 27],
  ["ยี่สิบหก", 26],
  ["ยี่สิบห้า", 25],
  ["ยี่สิบสี่", 24],
  ["ยี่สิบสาม", 23],
  ["ยี่สิบสอง", 22],
  ["ยี่สิบเอ็ด", 21],
  ["ยี่สิบ", 20],
  ["สิบเก้า", 19],
  ["สิบแปด", 18],
  ["สิบเจ็ด", 17],
  ["สิบหก", 16],
  ["สิบห้า", 15],
  ["สิบสี่", 14],
  ["สิบสาม", 13],
  ["สิบสอง", 12],
  ["สิบเอ็ด", 11],
  ["สิบ", 10],
  ["เก้า", 9],
  ["แปด", 8],
  ["เจ็ด", 7],
  ["หก", 6],
  ["ห้า", 5],
  ["สี่", 4],
  ["สาม", 3],
  ["สอง", 2],
  ["หนึ่ง", 1],
];

export type ParsedQuantity = {
  quantity: number;
  /** index เริ่มต้นของจำนวนที่อ่านได้ */
  start: number;
  /** index หลังจำนวนที่อ่านได้ */
  end: number;
  explicitMultiplier: boolean;
};

function readUnit(text: string, index: number): string {
  for (const unit of UNIT_WORDS) {
    if (text.startsWith(unit, index)) return unit;
  }
  return "";
}

function readThaiNumber(
  text: string,
  index: number,
): { quantity: number; end: number } | null {
  for (const [word, value] of THAI_NUMBER_WORDS) {
    if (text.startsWith(word, index)) {
      return { quantity: value, end: index + word.length };
    }
  }
  return null;
}

/**
 * อ่านจำนวนที่ตำแหน่ง index พอดี (ไม่ข้ามตัวอักษรอื่น)
 * คืน null เมื่อไม่ใช่จำนวนที่ใช้เป็นจำนวนสินค้า
 */
export function readQuantityAt(
  text: string,
  index: number,
): ParsedQuantity | null {
  let cursor = index;
  let explicitMultiplier = false;

  if (text[cursor] === "x" || text[cursor] === "×") {
    explicitMultiplier = true;
    cursor += 1;
  } else if (text.startsWith("คูณ", cursor)) {
    explicitMultiplier = true;
    cursor += "คูณ".length;
  }

  const thaiNumber = readThaiNumber(text, cursor);
  let quantity: number;
  let numberEnd: number;

  if (thaiNumber) {
    quantity = thaiNumber.quantity;
    numberEnd = thaiNumber.end;
  } else {
    const digitMatch = /^\d{1,3}(?!\d)/.exec(text.slice(cursor));
    if (!digitMatch) return null;
    quantity = Number(digitMatch[0]);
    numberEnd = cursor + digitMatch[0].length;
  }

  const unit = readUnit(text, numberEnd);
  const end = numberEnd + unit.length;

  // "80 บาท" คือราคา ไม่ใช่จำนวน
  if (text.startsWith("บาท", end) || text[end] === "฿") return null;

  if (!Number.isInteger(quantity) || quantity <= 0) return null;

  // เลขล้วนที่ไม่มีหน่วยหรือ x จำกัดไว้ 20 กันราคา/บ้านเลขที่ถูกอ่านเป็นจำนวน
  if (!explicitMultiplier && unit === "" && quantity > 20) return null;

  return { quantity, start: index, end, explicitMultiplier };
}

function isWordCharacter(char: string | undefined): boolean {
  if (!char) return false;
  return /[a-z0-9ก-๙]/.test(char);
}

/**
 * อ่านจำนวนที่ลงท้ายก่อนตำแหน่ง index พอดี ใช้กับรูปแบบ "2 แก้ว โกโก้ปั่น"
 * ต้องมีขอบคำก่อนจำนวน เพื่อไม่ให้เลขท้ายที่อยู่ก่อนหน้าถูกอ่านซ้ำ
 */
export function readQuantityEndingAt(
  text: string,
  index: number,
): ParsedQuantity | null {
  const maxLength = 12;
  const start = Math.max(0, index - maxLength);

  for (let cursor = start; cursor < index; cursor += 1) {
    const parsed = readQuantityAt(text, cursor);
    if (!parsed || parsed.end !== index) continue;

    // ตัวเลขที่อยู่ติดคำอื่น เช่น "บ้านเลขที่42" ไม่ใช่จำนวนสินค้า
    if (isWordCharacter(text[cursor - 1])) continue;

    return parsed;
  }

  return null;
}
