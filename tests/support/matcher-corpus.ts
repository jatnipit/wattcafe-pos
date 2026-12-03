export type MatcherCase = {
  text: string;
  expected: Array<{ name: string; quantity: number; unitPrice: number }>;
  note?: string;
};

const MENU_CASES = [
  { menu: "โกโก้", option: "ปั่น", unitPrice: 4000 },
  { menu: "ชาไทย", option: "เย็น", unitPrice: 3000 },
  { menu: "ชาเขียว", option: "ร้อน", unitPrice: 3000 },
  { menu: "กาแฟ", option: "ปั่น", unitPrice: 3500 },
  { menu: "อเมริกาโน่", option: "เย็น", unitPrice: 3500 },
  { menu: "มัทฉะ", option: "ปั่น", unitPrice: 4500 },
  { menu: "นมสด", option: "ร้อน", unitPrice: 2500 },
];

const QUANTITY_CASES = [
  { suffix: "", quantity: 1 },
  { suffix: " 2", quantity: 2 },
  { suffix: " 2 แก้ว", quantity: 2 },
  { suffix: " 2 แก้วครับ", quantity: 2 },
  { suffix: " 2 แก้วค่ะ", quantity: 2 },
  { suffix: " 2 แก้วนะคะ", quantity: 2 },
  { suffix: " x2", quantity: 2 },
  { suffix: " X3", quantity: 3 },
  { suffix: " x4 แก้ว", quantity: 4 },
  { suffix: " สอง", quantity: 2 },
  { suffix: " สองแก้ว", quantity: 2 },
  { suffix: " สามแก้ว", quantity: 3 },
  { suffix: " ๓ แก้ว", quantity: 3 },
  { suffix: " ๒", quantity: 2 },
  { suffix: " 3 ถ้วย", quantity: 3 },
  { suffix: " 4 ที่", quantity: 4 },
  { suffix: " 5 อัน", quantity: 5 },
  { suffix: " 6 ชิ้น", quantity: 6 },
  { suffix: " 10 แก้ว", quantity: 10 },
  { suffix: " ๑๐ แก้ว", quantity: 10 },
  { suffix: " 12 แก้ว", quantity: 12 },
];

const generatedCases: MatcherCase[] = MENU_CASES.flatMap((menuCase) =>
  QUANTITY_CASES.map((quantityCase) => ({
    text: `${menuCase.menu}${menuCase.option}${quantityCase.suffix}`,
    expected: [
      {
        name: `${menuCase.menu}${menuCase.option}`,
        quantity: quantityCase.quantity,
        unitPrice: menuCase.unitPrice,
      },
    ],
    note: `${menuCase.menu} + ${menuCase.option} + "${quantityCase.suffix}"`,
  })),
);

const specialCases: MatcherCase[] = [
  {
    text: "โกโก้ปั่น",
    expected: [{ name: "โกโก้ปั่น", quantity: 1, unitPrice: 4000 }],
    note: "เมนูกับค่าตัวเลือกต้องรวมเป็นรายการเดียว",
  },
  {
    text: "โกโก้ ปั่น",
    expected: [{ name: "โกโก้ปั่น", quantity: 1, unitPrice: 4000 }],
    note: "ช่องว่างไม่ควรแยกคำ",
  },
  {
    text: "โกโก้ปั่นครับ",
    expected: [{ name: "โกโก้ปั่น", quantity: 1, unitPrice: 4000 }],
  },
  {
    text: "โกโก้ปั่นนะคะ",
    expected: [{ name: "โกโก้ปั่น", quantity: 1, unitPrice: 4000 }],
  },
  {
    text: "โกโก้ปั่นจ้า",
    expected: [{ name: "โกโก้ปั่น", quantity: 1, unitPrice: 4000 }],
  },
  {
    text: "โกโก้ปั่น 2 แก้ว 80 บาท",
    expected: [{ name: "โกโก้ปั่น", quantity: 2, unitPrice: 4000 }],
    note: "ราคาที่ตามมาหลังจำนวนไม่ถูกอ่านเป็นจำนวน",
  },
  {
    text: "โกโก้ปั่น 80 บาท",
    expected: [{ name: "โกโก้ปั่น", quantity: 1, unitPrice: 4000 }],
    note: "เลขราคามากกว่า 20 ไม่ใช่จำนวนเมื่อไม่มีหน่วย",
  },
  {
    text: "โกโก้ปั่น 0",
    expected: [{ name: "โกโก้ปั่น", quantity: 1, unitPrice: 4000 }],
  },
  {
    text: "โกโก้ปั่น 21",
    expected: [{ name: "โกโก้ปั่น", quantity: 1, unitPrice: 4000 }],
    note: "เลขล้วนเกิน 20 ไม่ถือเป็นจำนวน",
  },
  {
    text: "โกโก้ปั่น -1",
    expected: [{ name: "โกโก้ปั่น", quantity: 1, unitPrice: 4000 }],
  },
  {
    text: "โกโก้ปั่น2แก้วชาไทย1แก้ว",
    expected: [
      { name: "โกโก้ปั่น", quantity: 2, unitPrice: 4000 },
      { name: "ชาไทย", quantity: 1, unitPrice: 3000 },
    ],
  },
  {
    text: "โกโก้ชาไทย",
    expected: [
      { name: "โกโก้", quantity: 1, unitPrice: 3500 },
      { name: "ชาไทย", quantity: 1, unitPrice: 3000 },
    ],
  },
  {
    text: "ชาไทยเย็นหวานน้อย1แก้ว",
    expected: [
      { name: "ชาไทยเย็นหวานน้อย", quantity: 1, unitPrice: 3000 },
    ],
  },
  {
    text: "กาแฟโบราณ 2 แก้ว",
    expected: [{ name: "กาแฟ", quantity: 2, unitPrice: 3000 }],
    note: "คำยาวที่สุดต้องชนะคำสั้น",
  },
  {
    text: "mocha 2",
    expected: [{ name: "โกโก้", quantity: 2, unitPrice: 3500 }],
    note: "alias ภาษาอังกฤษไม่สนตัวพิมพ์",
  },
  {
    text: "MOCHA 2 แก้ว",
    expected: [{ name: "โกโก้", quantity: 2, unitPrice: 3500 }],
  },
  {
    text: "ปั่น",
    expected: [],
    note: "ค่าตัวเลือกไม่มีเมนูจึงคิดราคาไม่ได้",
  },
  {
    text: "หวานน้อย",
    expected: [],
  },
  {
    text: "สวัสดีครับ",
    expected: [],
  },
  {
    text: "ขอบคุณนะคะ",
    expected: [],
  },
  {
    text: "ส่งบ้านเลขที่ 42 หมู่ 5 นะคะ",
    expected: [],
  },
  {
    text: "บ้านเลขที่42โกโก้ปั่น",
    expected: [{ name: "โกโก้ปั่น", quantity: 1, unitPrice: 4000 }],
    note: "เลขในที่อยู่ก่อนเมนูไม่ถูกอ่านเป็นจำนวน",
  },
  {
    text: "2 แก้ว โกโก้ปั่น",
    expected: [{ name: "โกโก้ปั่น", quantity: 2, unitPrice: 4000 }],
    note: "จำนวนนำหน้าเมนู",
  },
  {
    text: "2 แก้วโกโก้ปั่น",
    expected: [{ name: "โกโก้ปั่น", quantity: 2, unitPrice: 4000 }],
  },
  {
    text: "x2 โกโก้ปั่น",
    expected: [{ name: "โกโก้ปั่น", quantity: 2, unitPrice: 4000 }],
  },
  {
    text: "โกโก้ปั่น x2",
    expected: [{ name: "โกโก้ปั่น", quantity: 2, unitPrice: 4000 }],
  },
  {
    text: "โกโก้ปั่นคูณ2",
    expected: [{ name: "โกโก้ปั่น", quantity: 2, unitPrice: 4000 }],
  },
  {
    text: "โกโก้ปั่นสิบสองแก้ว",
    expected: [{ name: "โกโก้ปั่น", quantity: 12, unitPrice: 4000 }],
  },
  {
    text: "โกโก้ปั่นสิบเก้า",
    expected: [{ name: "โกโก้ปั่น", quantity: 19, unitPrice: 4000 }],
  },
  {
    text: "โกโก้ปั่นยี่สิบ",
    expected: [{ name: "โกโก้ปั่น", quantity: 20, unitPrice: 4000 }],
  },
  {
    text: "โกโก้ปั่นยี่สิบเอ็ดแก้ว",
    expected: [{ name: "โกโก้ปั่น", quantity: 21, unitPrice: 4000 }],
  },
  {
    text: "โกโก้ปั่นสองแก้วชาเขียวร้อนหนึ่งแก้ว",
    expected: [
      { name: "โกโก้ปั่น", quantity: 2, unitPrice: 4000 },
      { name: "ชาเขียวร้อน", quantity: 1, unitPrice: 3000 },
    ],
  },
  {
    text: "โกโก้เย็น",
    expected: [{ name: "โกโก้เย็น", quantity: 1, unitPrice: 3500 }],
  },
  {
    text: "โกโก้ร้อน 3 แก้ว",
    expected: [{ name: "โกโก้ร้อน", quantity: 3, unitPrice: 3500 }],
  },
  {
    text: "โกโก้ปั่นหวานน้อย",
    expected: [
      { name: "โกโก้ปั่นหวานน้อย", quantity: 1, unitPrice: 4000 },
    ],
  },
  {
    text: "โกโก้ปั่นหวานน้อย 2 แก้ว",
    expected: [
      { name: "โกโก้ปั่นหวานน้อย", quantity: 2, unitPrice: 4000 },
    ],
  },
  {
    text: "โกโก้ปั่นไม่หวาน 1 แก้ว",
    expected: [
      { name: "โกโก้ปั่นไม่หวาน", quantity: 1, unitPrice: 4000 },
    ],
  },
  {
    text: "โกโก้ปั่น2ชาไทยเย็น3",
    expected: [
      { name: "โกโก้ปั่น", quantity: 2, unitPrice: 4000 },
      { name: "ชาไทยเย็น", quantity: 3, unitPrice: 3000 },
    ],
  },
  {
    text: "โกโก้ ปั่น ๒ แก้ว",
    expected: [{ name: "โกโก้ปั่น", quantity: 2, unitPrice: 4000 }],
  },
  {
    text: "โกโก้ปั่นแปดแก้ว",
    expected: [{ name: "โกโก้ปั่น", quantity: 8, unitPrice: 4000 }],
  },
  {
    text: "โกโก้ปั่นเก้าแก้ว",
    expected: [{ name: "โกโก้ปั่น", quantity: 9, unitPrice: 4000 }],
  },
  {
    text: "โกโก้ปั่นสิบแก้ว",
    expected: [{ name: "โกโก้ปั่น", quantity: 10, unitPrice: 4000 }],
  },
  {
    text: "โกโก้ปั่นสิบเอ็ดแก้ว",
    expected: [{ name: "โกโก้ปั่น", quantity: 11, unitPrice: 4000 }],
  },
  {
    text: "โกโก้ปั่นยี่สิบเก้าแก้ว",
    expected: [{ name: "โกโก้ปั่น", quantity: 29, unitPrice: 4000 }],
  },
  {
    text: "โกโก้ปั่นสามสิบเก้าแก้ว",
    expected: [{ name: "โกโก้ปั่น", quantity: 39, unitPrice: 4000 }],
  },
  {
    text: "โกโก้ปั่นเก้าสิบเก้าแก้ว",
    expected: [{ name: "โกโก้ปั่น", quantity: 99, unitPrice: 4000 }],
  },
  {
    text: "โกโก้ปั่น 99 แก้ว",
    expected: [{ name: "โกโก้ปั่น", quantity: 99, unitPrice: 4000 }],
  },
  {
    text: "โกโก้ปั่น x99",
    expected: [{ name: "โกโก้ปั่น", quantity: 99, unitPrice: 4000 }],
  },
];

export const matcherCorpus: MatcherCase[] = [
  ...generatedCases,
  ...specialCases,
];
