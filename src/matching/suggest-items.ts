import type {
  DictionaryOptionValue,
  DictionaryTerm,
  MatchDictionary,
  ProposedItem,
  ProposedOption,
  SuggestItemsResult,
} from "@/src/matching/types";
import { normalizeText } from "@/src/matching/normalize";
import { readQuantityAt, readQuantityEndingAt } from "@/src/matching/quantity";

type MenuMatch = {
  kind: "menu";
  start: number;
  end: number;
  menuId: string;
  menuName: string;
  basePrice: number;
  term: string;
};

type OptionMatch = {
  kind: "option";
  start: number;
  end: number;
  option: DictionaryOptionValue;
  term: string;
};

type TermMatch = MenuMatch | OptionMatch;

type MenuLookup = {
  id: string;
  name: string;
  basePrice: number;
};

/**
 * จับคำที่ตั้งราคาในข้อความและเสนอรายการพร้อมราคาคร่าว ๆ
 *
 * หลักการ (FR-009 ถึง FR-013):
 * - ใช้เฉพาะเมนูที่เปิดขายและค่าตัวเลือกที่เปิดใช้งาน
 * - จับคำที่ยาวที่สุดก่อน แล้วเดินหน้าต่อ ไม่นับคำที่ทับซ้อน
 * - ค่าตัวเลือกที่ติดกับเมนูรวมเป็นรายการเดียว เช่น "โกโก้ปั่น"
 * - จำนวนอ่านได้ทั้งนำหน้าและตามหลังรายการ
 *
 * ไม่แตะฐานข้อมูลและไม่เปลี่ยนสถานะใด ๆ
 */
export function suggestItems(
  dictionary: MatchDictionary,
  input: string,
): SuggestItemsResult {
  const text = normalizeText(input);

  if (text.length === 0) {
    return { items: [], unmatched: "" };
  }

  const menus = new Map<string, MenuLookup>();
  for (const menu of dictionary.menus) {
    if (!menu.isAvailable) continue;
    menus.set(menu.id, {
      id: menu.id,
      name: menu.name,
      basePrice: menu.basePrice,
    });
  }

  const optionValues = new Map<string, DictionaryOptionValue>();
  for (const option of dictionary.optionValues) {
    if (!option.isActive) continue;
    optionValues.set(option.id, option);
  }

  const allowedGroups = new Set(
    dictionary.menuOptionGroups.map(
      (link) => `${link.menuId}:${link.optionGroupId}`,
    ),
  );
  const priceOverrides = new Map<string, number>();

  for (const link of dictionary.menuOptionGroups) {
    if (link.priceOverride !== null) {
      priceOverrides.set(
        `${link.menuId}:${link.optionGroupId}`,
        link.priceOverride,
      );
    }
  }

  const terms = buildTermIndex(dictionary.terms, menus, optionValues);
  const matches = findMatches(text, terms);
  const covered = new Array<boolean>(text.length).fill(false);
  const items: ProposedItem[] = [];

  let index = 0;

  while (index < matches.length) {
    const match = matches[index];

    if (match.kind !== "menu") {
      index += 1;
      continue;
    }

    const options: ProposedOption[] = [];
    let end = match.end;
    let next = index + 1;

    while (next < matches.length) {
      const candidate = matches[next];

      if (candidate.kind !== "option" || candidate.start !== end) break;

      const allowed =
        allowedGroups.size === 0 ||
        allowedGroups.has(
          `${match.menuId}:${candidate.option.optionGroupId}`,
        );

      if (!allowed) break;

      const override = priceOverrides.get(
        `${match.menuId}:${candidate.option.optionGroupId}`,
      );

      options.push({
        optionValueId: candidate.option.id,
        name: candidate.option.name,
        additionalPrice: override ?? candidate.option.additionalPrice,
      });
      end = candidate.end;
      next += 1;
    }

    let quantity = readQuantityAt(text, end);

    if (!quantity) {
      quantity = readQuantityEndingAt(text, match.start);
    }

    const quantityValue = quantity?.quantity ?? 1;
    const itemEnd = quantity?.end ?? end;

    const unitPrice =
      match.basePrice +
      options.reduce((sum, option) => sum + option.additionalPrice, 0);

    items.push({
      menuId: match.menuId,
      name: [match.menuName, ...options.map((option) => option.name)].join(""),
      quantity: quantityValue,
      unitPrice,
      options,
    });

    if (quantity && quantity.start < match.start) {
      markCovered(covered, quantity.start, match.start);
    }
    markCovered(covered, match.start, itemEnd);

    index = next;
  }

  return { items, unmatched: collectUnmatched(text, covered) };
}

function buildTermIndex(
  terms: DictionaryTerm[],
  menus: Map<string, MenuLookup>,
  optionValues: Map<string, DictionaryOptionValue>,
): Array<
  | { kind: "menu"; term: string; menu: MenuLookup }
  | { kind: "option"; term: string; option: DictionaryOptionValue }
> {
  const seen = new Set<string>();
  const result: Array<
    | { kind: "menu"; term: string; menu: MenuLookup }
    | { kind: "option"; term: string; option: DictionaryOptionValue }
  > = [];

  for (const entry of terms) {
    const normalized = normalizeText(entry.normalizedTerm || entry.term);

    // คำที่ normalize แล้วว่าง เช่น "ครับ" ไม่ควรใช้จับคำ
    if (normalized.length === 0 || seen.has(normalized)) continue;

    if (entry.menuId) {
      const menu = menus.get(entry.menuId);
      if (!menu) continue;
      seen.add(normalized);
      result.push({ kind: "menu", term: normalized, menu });
      continue;
    }

    if (entry.optionValueId) {
      const option = optionValues.get(entry.optionValueId);
      if (!option) continue;
      seen.add(normalized);
      result.push({ kind: "option", term: normalized, option });
    }
  }

  // คำยาวที่สุดก่อน เพื่อให้ "กาแฟโบราณ" ชนะ "กาแฟ"
  return result.sort((a, b) => b.term.length - a.term.length);
}

function findMatches(
  text: string,
  terms: ReturnType<typeof buildTermIndex>,
): TermMatch[] {
  const matches: TermMatch[] = [];
  let index = 0;

  while (index < text.length) {
    let matched = false;

    for (const entry of terms) {
      if (!text.startsWith(entry.term, index)) continue;

      if (entry.kind === "menu") {
        matches.push({
          kind: "menu",
          start: index,
          end: index + entry.term.length,
          menuId: entry.menu.id,
          menuName: entry.menu.name,
          basePrice: entry.menu.basePrice,
          term: entry.term,
        });
      } else {
        matches.push({
          kind: "option",
          start: index,
          end: index + entry.term.length,
          option: entry.option,
          term: entry.term,
        });
      }

      index += entry.term.length;
      matched = true;
      break;
    }

    if (!matched) index += 1;
  }

  return matches;
}

function markCovered(
  covered: boolean[],
  start: number,
  end: number,
): void {
  for (let index = start; index < end; index += 1) {
    covered[index] = true;
  }
}

function collectUnmatched(text: string, covered: boolean[]): string {
  let result = "";

  for (let index = 0; index < text.length; index += 1) {
    if (!covered[index]) result += text[index];
  }

  return result;
}
