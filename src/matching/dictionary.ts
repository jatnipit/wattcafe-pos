import type { SupabaseClient } from "@supabase/supabase-js";

import type {
  DictionaryMenu,
  DictionaryMenuOptionGroup,
  DictionaryOptionValue,
  DictionaryTerm,
  MatchDictionary,
} from "@/src/matching/types";

type MenuRow = {
  id: string;
  name: string;
  base_price: number;
  is_available: boolean;
};

type OptionValueRow = {
  id: string;
  option_group_id: string;
  name: string;
  additional_price: number;
  is_active: boolean;
};

type MenuOptionGroupRow = {
  menu_id: string;
  option_group_id: string;
  price_override: number | null;
};

type TermRow = {
  term: string;
  normalized_term: string;
  menu_id: string | null;
  option_value_id: string | null;
};

/**
 * โหลดพจนานุกรมคำที่ตั้งราคาครั้งเดียวต่อ webhook
 *
 * อ่านผ่าน service role เพราะ webhook ไม่มี session ของผู้ใช้
 * ถ้าตารางใดอ่านไม่ได้ให้ throw เพื่อให้ webhook ตอบ 500 และ LINE ส่งซ้ำ
 * ดีกว่าปล่อยข้อความเข้าโดยไม่มีรายการโดยไม่มีร่องรอย
 */
export async function loadMatchDictionary(
  client: SupabaseClient,
): Promise<MatchDictionary> {
  const [menus, optionValues, links, terms] = await Promise.all([
    client
      .from("menus")
      .select("id, name, base_price, is_available"),
    client
      .from("option_values")
      .select("id, option_group_id, name, additional_price, is_active"),
    client
      .from("menu_option_groups")
      .select("menu_id, option_group_id, price_override"),
    client
      .from("priced_terms")
      .select("term, normalized_term, menu_id, option_value_id"),
  ]);

  for (const result of [menus, optionValues, links, terms]) {
    if (result.error) throw result.error;
  }

  return {
    menus: ((menus.data ?? []) as MenuRow[]).map<DictionaryMenu>((row) => ({
      id: row.id,
      name: row.name,
      basePrice: row.base_price,
      isAvailable: row.is_available,
    })),
    optionValues: ((optionValues.data ?? []) as OptionValueRow[]).map<
      DictionaryOptionValue
    >((row) => ({
      id: row.id,
      optionGroupId: row.option_group_id,
      name: row.name,
      additionalPrice: row.additional_price,
      isActive: row.is_active,
    })),
    menuOptionGroups: ((links.data ?? []) as MenuOptionGroupRow[]).map<
      DictionaryMenuOptionGroup
    >((row) => ({
      menuId: row.menu_id,
      optionGroupId: row.option_group_id,
      priceOverride: row.price_override,
    })),
    terms: ((terms.data ?? []) as TermRow[]).map<DictionaryTerm>((row) => ({
      term: row.term,
      normalizedTerm: row.normalized_term,
      menuId: row.menu_id,
      optionValueId: row.option_value_id,
    })),
  };
}
