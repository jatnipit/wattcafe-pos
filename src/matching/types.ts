/**
 * รูปร่างข้อมูลของ Term Matcher
 *
 * เงินทุกค่าเป็นจำนวนเต็มหน่วยสตางค์ เพื่อไม่ให้เกิดเศษทศนิยม
 * Matcher เป็นฟังก์ชันบริสุทธิ์: รับพจนานุกรมกับข้อความ คืนรายการที่เสนอ
 * ไม่แตะฐานข้อมูลและไม่รู้จัก LINE
 */

export type DictionaryMenu = {
  id: string;
  name: string;
  basePrice: number;
  isAvailable: boolean;
};

export type DictionaryOptionValue = {
  id: string;
  optionGroupId: string;
  name: string;
  additionalPrice: number;
  isActive: boolean;
};

export type DictionaryMenuOptionGroup = {
  menuId: string;
  optionGroupId: string;
  /** แทนราคาบวกของค่าตัวเลือกในกลุ่มนี้เฉพาะเมนูนี้ (null = ใช้ราคาปกติ) */
  priceOverride: number | null;
};

export type DictionaryTerm = {
  /** คำที่ร้านพิมพ์ อาจเป็นชื่อเมนูหรือคำเรียก */
  term: string;
  /** รูป normalize ที่ใช้จับคู่จริง */
  normalizedTerm: string;
  menuId: string | null;
  optionValueId: string | null;
};

export type MatchDictionary = {
  menus: DictionaryMenu[];
  optionValues: DictionaryOptionValue[];
  menuOptionGroups: DictionaryMenuOptionGroup[];
  terms: DictionaryTerm[];
};

export type ProposedOption = {
  optionValueId: string;
  name: string;
  additionalPrice: number;
};

export type ProposedItem = {
  menuId: string;
  /** ชื่อที่ประกอบจากเมนูและค่าตัวเลือกที่จับได้ */
  name: string;
  quantity: number;
  /** ราคาต่อหน่วยรวมค่าตัวเลือกแล้ว */
  unitPrice: number;
  options: ProposedOption[];
};

export type SuggestItemsResult = {
  items: ProposedItem[];
  /** ส่วนของข้อความที่จับเป็นเมนูไม่ได้ หลัง normalize */
  unmatched: string;
};
