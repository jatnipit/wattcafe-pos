import type { MatchDictionary } from "@/src/matching/types";

const MENUS = [
  { id: "menu-mocha", name: "โกโก้", basePrice: 3500 },
  { id: "menu-thai-tea", name: "ชาไทย", basePrice: 3000 },
  { id: "menu-green-tea", name: "ชาเขียว", basePrice: 3000 },
  { id: "menu-coffee", name: "กาแฟ", basePrice: 3000 },
  { id: "menu-americano", name: "อเมริกาโน่", basePrice: 3500 },
  { id: "menu-matcha", name: "มัทฉะ", basePrice: 4000 },
  { id: "menu-milk", name: "นมสด", basePrice: 2500 },
];

const OPTION_VALUES = [
  {
    id: "option-blended",
    optionGroupId: "group-form",
    name: "ปั่น",
    additionalPrice: 500,
  },
  {
    id: "option-cold",
    optionGroupId: "group-form",
    name: "เย็น",
    additionalPrice: 0,
  },
  {
    id: "option-hot",
    optionGroupId: "group-form",
    name: "ร้อน",
    additionalPrice: 0,
  },
  {
    id: "option-less-sweet",
    optionGroupId: "group-sweet",
    name: "หวานน้อย",
    additionalPrice: 0,
  },
  {
    id: "option-normal-sweet",
    optionGroupId: "group-sweet",
    name: "หวานปกติ",
    additionalPrice: 0,
  },
  {
    id: "option-no-sweet",
    optionGroupId: "group-sweet",
    name: "ไม่หวาน",
    additionalPrice: 0,
  },
];

const ALIASES = [
  { term: "กาแฟโบราณ", menuId: "menu-coffee" },
  { term: "mocha", menuId: "menu-mocha" },
  { term: "ชาเย็น", menuId: "menu-thai-tea" },
];

export const testDictionary: MatchDictionary = {
  menus: MENUS.map((menu) => ({ ...menu, isAvailable: true })),
  optionValues: OPTION_VALUES.map((option) => ({
    ...option,
    isActive: true,
  })),
  menuOptionGroups: MENUS.flatMap((menu) => [
    { menuId: menu.id, optionGroupId: "group-form", priceOverride: null },
    { menuId: menu.id, optionGroupId: "group-sweet", priceOverride: null },
  ]),
  terms: [
    ...MENUS.map((menu) => ({
      term: menu.name,
      normalizedTerm: menu.name,
      menuId: menu.id,
      optionValueId: null,
    })),
    ...OPTION_VALUES.map((option) => ({
      term: option.name,
      normalizedTerm: option.name,
      menuId: null,
      optionValueId: option.id,
    })),
    ...ALIASES.map((alias) => ({
      term: alias.term,
      normalizedTerm: alias.term,
      menuId: alias.menuId,
      optionValueId: null,
    })),
  ],
};

export const menuPrices: Record<string, number> = Object.fromEntries(
  MENUS.map((menu) => [menu.name, menu.basePrice]),
);

export const optionPrices: Record<string, number> = Object.fromEntries(
  OPTION_VALUES.map((option) => [option.name, option.additionalPrice]),
);
