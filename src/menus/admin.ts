import type { SupabaseClient } from "@supabase/supabase-js";

import { normalizeText } from "@/src/matching/normalize";

/**
 * Menu Admin — จัดการเมนู กลุ่มตัวเลือก ค่าตัวเลือก และคำเรียก
 *
 * ทุกฟังก์ชันคาดว่าเรียกด้วย service_role หลังตรวจสิทธิ์ Super Admin แล้ว
 * เงินทุกค่าเป็นจำนวนเต็มหน่วยสตางค์เหมือนทั้งระบบ
 */

const MAX_NAME_LENGTH = 80;
const MAX_PRICE = 1_000_000;
const MAX_TERM_LENGTH = 80;
const MAX_SELECT = 20;

const UUID_PATTERN =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export function isMenuAdminId(value: string): boolean {
  return UUID_PATTERN.test(value);
}

export class InvalidMenuAdminError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "InvalidMenuAdminError";
  }
}

export class DuplicateMenuAdminTermError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "DuplicateMenuAdminTermError";
  }
}

export class MenuAdminNotFoundError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "MenuAdminNotFoundError";
  }
}

/** แปลง error ของโดเมนเป็น status/code สำหรับ API */
export function describeMenuAdminError(
  error: unknown,
): { status: 404 | 409 | 422; code: string; message: string } | null {
  if (error instanceof InvalidMenuAdminError) {
    return { status: 422, code: "invalid_menu_admin", message: error.message };
  }
  if (error instanceof DuplicateMenuAdminTermError) {
    return { status: 409, code: "duplicate_term", message: error.message };
  }
  if (error instanceof MenuAdminNotFoundError) {
    return { status: 404, code: "not_found", message: error.message };
  }
  return null;
}

export type AdminPricedTerm = {
  id: string;
  term: string;
  normalizedTerm: string;
  menuId: string | null;
  optionValueId: string | null;
};

export type AdminOptionValue = {
  id: string;
  optionGroupId: string;
  name: string;
  additionalPrice: number;
  isActive: boolean;
  terms: AdminPricedTerm[];
};

export type AdminOptionGroup = {
  id: string;
  name: string;
  isRequired: boolean;
  minSelect: number;
  maxSelect: number;
  values: AdminOptionValue[];
};

export type AdminMenu = {
  id: string;
  name: string;
  basePrice: number;
  isAvailable: boolean;
  terms: AdminPricedTerm[];
  optionGroupIds: string[];
};

export type MenuAdminData = {
  menus: AdminMenu[];
  optionGroups: AdminOptionGroup[];
};

export type MenuSummary = {
  id: string;
  name: string;
  basePrice: number;
  isAvailable: boolean;
};

export type OptionGroupSummary = {
  id: string;
  name: string;
  isRequired: boolean;
  minSelect: number;
  maxSelect: number;
};

export type OptionValueSummary = {
  id: string;
  optionGroupId: string;
  name: string;
  additionalPrice: number;
  isActive: boolean;
};

type MenuRow = {
  id: string;
  name: string;
  base_price: number;
  is_available: boolean;
};

type GroupRow = {
  id: string;
  name: string;
  is_required: boolean;
  min_select: number;
  max_select: number;
};

type ValueRow = {
  id: string;
  option_group_id: string;
  name: string;
  additional_price: number;
  is_active: boolean;
};

type TermRow = {
  id: string;
  term: string;
  normalized_term: string;
  menu_id: string | null;
  option_value_id: string | null;
};

type LinkRow = {
  menu_id: string;
  option_group_id: string;
};

function readRecord(body: unknown): Record<string, unknown> {
  if (typeof body !== "object" || body === null || Array.isArray(body)) {
    throw new InvalidMenuAdminError("body ต้องเป็น object");
  }
  return body as Record<string, unknown>;
}

/** ชื่อที่แสดงตัดช่องว่างหัวท้ายและยุบช่องว่างซ้อนให้เหลือหนึ่งช่อง */
export function normalizeAdminName(value: string): string {
  return value.trim().replace(/\s+/g, " ");
}

function parseName(value: unknown, label: string): string {
  if (typeof value !== "string") {
    throw new InvalidMenuAdminError(`${label}ต้องเป็นข้อความ`);
  }

  const name = normalizeAdminName(value);

  if (name.length === 0 || name.length > MAX_NAME_LENGTH) {
    throw new InvalidMenuAdminError(
      `${label}ต้องยาว 1–${MAX_NAME_LENGTH} ตัวอักษร`,
    );
  }

  return name;
}

function parsePrice(value: unknown, label: string): number {
  if (
    typeof value !== "number" ||
    !Number.isInteger(value) ||
    value < 0 ||
    value > MAX_PRICE
  ) {
    throw new InvalidMenuAdminError(
      `${label}ต้องเป็นจำนวนเต็ม 0–${MAX_PRICE} สตางค์`,
    );
  }

  return value;
}

function parseBoolean(value: unknown, label: string): boolean {
  if (typeof value !== "boolean") {
    throw new InvalidMenuAdminError(`${label}ต้องเป็น true หรือ false`);
  }

  return value;
}

function parseSelectCount(
  value: unknown,
  label: string,
  minimum: number,
): number {
  if (
    typeof value !== "number" ||
    !Number.isInteger(value) ||
    value < minimum ||
    value > MAX_SELECT
  ) {
    throw new InvalidMenuAdminError(
      `${label}ต้องเป็นจำนวนเต็ม ${minimum}–${MAX_SELECT}`,
    );
  }

  return value;
}

function parseUuid(value: unknown, label: string): string {
  if (typeof value !== "string" || !UUID_PATTERN.test(value)) {
    throw new InvalidMenuAdminError(`${label}ไม่ถูกต้อง`);
  }

  return value;
}

function parseTerm(value: unknown): { term: string; normalized: string } {
  if (typeof value !== "string") {
    throw new InvalidMenuAdminError("คำเรียกต้องเป็นข้อความ");
  }

  const term = value.trim();

  if (term.length === 0 || term.length > MAX_TERM_LENGTH) {
    throw new InvalidMenuAdminError(
      `คำเรียกต้องยาว 1–${MAX_TERM_LENGTH} ตัวอักษร`,
    );
  }

  const normalized = normalizeText(term);

  if (normalized.length === 0) {
    throw new InvalidMenuAdminError(
      `คำว่า "${term}" ไม่เหลือคำที่ใช้จับได้หลัง normalize`,
    );
  }

  return { term, normalized };
}

function mapMenu(row: MenuRow): MenuSummary {
  return {
    id: row.id,
    name: row.name,
    basePrice: row.base_price,
    isAvailable: row.is_available,
  };
}

function mapGroup(row: GroupRow): OptionGroupSummary {
  return {
    id: row.id,
    name: row.name,
    isRequired: row.is_required,
    minSelect: row.min_select,
    maxSelect: row.max_select,
  };
}

function mapValue(row: ValueRow): OptionValueSummary {
  return {
    id: row.id,
    optionGroupId: row.option_group_id,
    name: row.name,
    additionalPrice: row.additional_price,
    isActive: row.is_active,
  };
}

function mapTerm(row: TermRow): AdminPricedTerm {
  return {
    id: row.id,
    term: row.term,
    normalizedTerm: row.normalized_term,
    menuId: row.menu_id,
    optionValueId: row.option_value_id,
  };
}

/** อ่านข้อมูลทั้งหมดที่หน้าจอจัดการต้องใช้ในชุดเดียว */
export async function listMenuAdminData(
  client: SupabaseClient,
): Promise<MenuAdminData> {
  const [menusResult, groupsResult, valuesResult, termsResult, linksResult] =
    await Promise.all([
      client
        .from("menus")
        .select("id, name, base_price, is_available")
        .order("name", { ascending: true }),
      client
        .from("option_groups")
        .select("id, name, is_required, min_select, max_select")
        .order("name", { ascending: true }),
      client
        .from("option_values")
        .select(
          "id, option_group_id, name, additional_price, is_active",
        )
        .order("name", { ascending: true }),
      client
        .from("priced_terms")
        .select("id, term, normalized_term, menu_id, option_value_id")
        .order("term", { ascending: true }),
      client
        .from("menu_option_groups")
        .select("menu_id, option_group_id"),
    ]);

  for (const result of [
    menusResult,
    groupsResult,
    valuesResult,
    termsResult,
    linksResult,
  ]) {
    if (result.error) throw result.error;
  }

  const terms = ((termsResult.data ?? []) as unknown as TermRow[]).map(mapTerm);
  const termsByMenu = new Map<string, AdminPricedTerm[]>();
  const termsByValue = new Map<string, AdminPricedTerm[]>();

  for (const term of terms) {
    if (term.menuId) {
      const list = termsByMenu.get(term.menuId) ?? [];
      list.push(term);
      termsByMenu.set(term.menuId, list);
    } else if (term.optionValueId) {
      const list = termsByValue.get(term.optionValueId) ?? [];
      list.push(term);
      termsByValue.set(term.optionValueId, list);
    }
  }

  const valuesByGroup = new Map<string, AdminOptionValue[]>();

  for (const row of (valuesResult.data ?? []) as unknown as ValueRow[]) {
    const value = mapValue(row);
    const list = valuesByGroup.get(value.optionGroupId) ?? [];
    list.push({ ...value, terms: termsByValue.get(value.id) ?? [] });
    valuesByGroup.set(value.optionGroupId, list);
  }

  const groupIdsByMenu = new Map<string, string[]>();

  for (const link of (linksResult.data ?? []) as unknown as LinkRow[]) {
    const list = groupIdsByMenu.get(link.menu_id) ?? [];
    list.push(link.option_group_id);
    groupIdsByMenu.set(link.menu_id, list);
  }

  return {
    menus: ((menusResult.data ?? []) as unknown as MenuRow[]).map((row) => ({
      ...mapMenu(row),
      terms: termsByMenu.get(row.id) ?? [],
      optionGroupIds: groupIdsByMenu.get(row.id) ?? [],
    })),
    optionGroups: ((groupsResult.data ?? []) as unknown as GroupRow[]).map(
      (row) => ({
        ...mapGroup(row),
        values: valuesByGroup.get(row.id) ?? [],
      }),
    ),
  };
}

/** POST /api/menus/:id — แก้ชื่อ ราคา และสถานะเปิดขาย */
export async function updateMenu(
  client: SupabaseClient,
  menuId: string,
  body: unknown,
): Promise<MenuSummary> {
  const record = readRecord(body);

  const { data: current, error: readError } = await client
    .from("menus")
    .select("id, name, base_price, is_available")
    .eq("id", menuId)
    .maybeSingle();

  if (readError) throw readError;
  if (!current) throw new MenuAdminNotFoundError("ไม่พบเมนูนี้");

  const row = current as unknown as MenuRow;
  const name =
    record.name === undefined
      ? row.name
      : parseName(record.name, "ชื่อเมนู");
  const basePrice =
    record.basePrice === undefined
      ? row.base_price
      : parsePrice(record.basePrice, "ราคาเมนู");
  const isAvailable =
    record.isAvailable === undefined
      ? row.is_available
      : parseBoolean(record.isAvailable, "สถานะเปิดขาย");

  const normalized = normalizeText(name);

  if (normalized.length === 0) {
    throw new InvalidMenuAdminError(
      `ชื่อ "${name}" ไม่เหลือคำที่ใช้จับได้หลัง normalize`,
    );
  }

  const { data, error } = await client.rpc("update_menu_with_term", {
    p_menu_id: menuId,
    p_name: name,
    p_normalized_term: normalized,
    p_base_price: basePrice,
    p_is_available: isAvailable,
  });

  if (error) {
    if (error.code === "23505") {
      throw new DuplicateMenuAdminTermError(
        "มีคำที่ normalize แล้วซ้ำกับข้อมูลเดิม",
      );
    }
    if (error.code === "22023") {
      throw new InvalidMenuAdminError(error.message);
    }
    throw error;
  }

  const result = data as {
    outcome?: string;
    term?: string;
    menu?: MenuRow;
  };

  if (result.outcome === "not_found") {
    throw new MenuAdminNotFoundError("ไม่พบเมนูนี้");
  }
  if (result.outcome === "duplicate_term") {
    throw new DuplicateMenuAdminTermError(
      `คำว่า "${result.term ?? name}" มีอยู่แล้ว`,
    );
  }
  if (result.outcome !== "ok" || !result.menu) {
    throw new Error("คำตอบจากฐานข้อมูลไม่ถูกต้อง");
  }

  return mapMenu(result.menu);
}

/** DELETE /api/menus/:id */
export async function deleteMenu(
  client: SupabaseClient,
  menuId: string,
): Promise<void> {
  const { data, error } = await client
    .from("menus")
    .delete()
    .eq("id", menuId)
    .select("id");

  if (error) throw error;
  if ((data ?? []).length === 0) {
    throw new MenuAdminNotFoundError("ไม่พบเมนูนี้");
  }
}

/** POST /api/menus/:id/option-groups — ผูกกลุ่มตัวเลือกเข้ากับเมนู */
export async function linkMenuOptionGroup(
  client: SupabaseClient,
  menuId: string,
  body: unknown,
): Promise<void> {
  const record = readRecord(body);
  const optionGroupId = parseUuid(
    record.optionGroupId,
    "optionGroupId ",
  );

  const [menu, group] = await Promise.all([
    client.from("menus").select("id").eq("id", menuId).maybeSingle(),
    client
      .from("option_groups")
      .select("id")
      .eq("id", optionGroupId)
      .maybeSingle(),
  ]);

  if (menu.error) throw menu.error;
  if (group.error) throw group.error;
  if (!menu.data) throw new MenuAdminNotFoundError("ไม่พบเมนูนี้");
  if (!group.data) throw new MenuAdminNotFoundError("ไม่พบกลุ่มตัวเลือกนี้");

  const { error } = await client.from("menu_option_groups").upsert(
    { menu_id: menuId, option_group_id: optionGroupId },
    { onConflict: "menu_id,option_group_id", ignoreDuplicates: true },
  );

  if (error) throw error;
}

/** DELETE /api/menus/:id/option-groups/:groupId — เลิกผูกกลุ่ม */
export async function unlinkMenuOptionGroup(
  client: SupabaseClient,
  menuId: string,
  optionGroupId: string,
): Promise<void> {
  const { error } = await client
    .from("menu_option_groups")
    .delete()
    .eq("menu_id", menuId)
    .eq("option_group_id", optionGroupId);

  if (error) throw error;
}

/** POST /api/option-groups */
export async function createOptionGroup(
  client: SupabaseClient,
  body: unknown,
): Promise<OptionGroupSummary> {
  const record = readRecord(body);
  const name = parseName(record.name, "ชื่อกลุ่มตัวเลือก");
  const isRequired =
    record.isRequired === undefined
      ? false
      : parseBoolean(record.isRequired, "บังคับเลือก");
  const minSelect =
    record.minSelect === undefined
      ? 0
      : parseSelectCount(record.minSelect, "จำนวนขั้นต่ำ", 0);
  const maxSelect =
    record.maxSelect === undefined
      ? 1
      : parseSelectCount(record.maxSelect, "จำนวนสูงสุด", 1);

  if (isRequired && minSelect < 1) {
    throw new InvalidMenuAdminError(
      "กลุ่มที่บังคับเลือกต้องมีจำนวนขั้นต่ำอย่างน้อย 1",
    );
  }

  if (maxSelect < minSelect) {
    throw new InvalidMenuAdminError(
      "จำนวนสูงสุดต้องไม่น้อยกว่าจำนวนขั้นต่ำ",
    );
  }

  const { data, error } = await client
    .from("option_groups")
    .insert({
      name,
      is_required: isRequired,
      min_select: minSelect,
      max_select: maxSelect,
    })
    .select("id, name, is_required, min_select, max_select")
    .single();

  if (error) throw error;

  return mapGroup(data as unknown as GroupRow);
}

/** PATCH /api/option-groups/:id */
export async function updateOptionGroup(
  client: SupabaseClient,
  groupId: string,
  body: unknown,
): Promise<OptionGroupSummary> {
  const record = readRecord(body);

  const { data: current, error: readError } = await client
    .from("option_groups")
    .select("id, name, is_required, min_select, max_select")
    .eq("id", groupId)
    .maybeSingle();

  if (readError) throw readError;
  if (!current) throw new MenuAdminNotFoundError("ไม่พบกลุ่มตัวเลือกนี้");

  const row = current as unknown as GroupRow;
  const name =
    record.name === undefined
      ? row.name
      : parseName(record.name, "ชื่อกลุ่มตัวเลือก");
  const isRequired =
    record.isRequired === undefined
      ? row.is_required
      : parseBoolean(record.isRequired, "บังคับเลือก");
  const minSelect =
    record.minSelect === undefined
      ? row.min_select
      : parseSelectCount(record.minSelect, "จำนวนขั้นต่ำ", 0);
  const maxSelect =
    record.maxSelect === undefined
      ? row.max_select
      : parseSelectCount(record.maxSelect, "จำนวนสูงสุด", 1);

  if (isRequired && minSelect < 1) {
    throw new InvalidMenuAdminError(
      "กลุ่มที่บังคับเลือกต้องมีจำนวนขั้นต่ำอย่างน้อย 1",
    );
  }

  if (maxSelect < minSelect) {
    throw new InvalidMenuAdminError(
      "จำนวนสูงสุดต้องไม่น้อยกว่าจำนวนขั้นต่ำ",
    );
  }

  const { data, error } = await client
    .from("option_groups")
    .update({
      name,
      is_required: isRequired,
      min_select: minSelect,
      max_select: maxSelect,
      updated_at: new Date().toISOString(),
    })
    .eq("id", groupId)
    .select("id, name, is_required, min_select, max_select")
    .single();

  if (error) throw error;

  return mapGroup(data as unknown as GroupRow);
}

/** DELETE /api/option-groups/:id */
export async function deleteOptionGroup(
  client: SupabaseClient,
  groupId: string,
): Promise<void> {
  const { data, error } = await client
    .from("option_groups")
    .delete()
    .eq("id", groupId)
    .select("id");

  if (error) throw error;
  if ((data ?? []).length === 0) {
    throw new MenuAdminNotFoundError("ไม่พบกลุ่มตัวเลือกนี้");
  }
}

/** POST /api/option-values */
export async function createOptionValue(
  client: SupabaseClient,
  body: unknown,
): Promise<OptionValueSummary> {
  const record = readRecord(body);
  const optionGroupId = parseUuid(
    record.optionGroupId,
    "optionGroupId ",
  );
  const name = parseName(record.name, "ชื่อค่าตัวเลือก");
  const additionalPrice =
    record.additionalPrice === undefined
      ? 0
      : parsePrice(record.additionalPrice, "ราคาบวก");
  const isActive =
    record.isActive === undefined
      ? true
      : parseBoolean(record.isActive, "สถานะใช้งาน");

  const normalized = normalizeText(name);

  if (normalized.length === 0) {
    throw new InvalidMenuAdminError(
      `ชื่อ "${name}" ไม่เหลือคำที่ใช้จับได้หลัง normalize`,
    );
  }

  const { data, error } = await client.rpc("create_option_value_with_term", {
    p_option_group_id: optionGroupId,
    p_name: name,
    p_normalized_term: normalized,
    p_additional_price: additionalPrice,
    p_is_active: isActive,
  });

  if (error) {
    if (error.code === "23505") {
      throw new DuplicateMenuAdminTermError(
        "มีคำที่ normalize แล้วซ้ำกับข้อมูลเดิม",
      );
    }
    if (error.code === "22023") {
      throw new InvalidMenuAdminError(error.message);
    }
    throw error;
  }

  const result = data as {
    outcome?: string;
    term?: string;
    value?: ValueRow;
  };

  if (result.outcome === "not_found") {
    throw new MenuAdminNotFoundError("ไม่พบกลุ่มตัวเลือกนี้");
  }
  if (result.outcome === "duplicate_term") {
    throw new DuplicateMenuAdminTermError(
      `คำว่า "${result.term ?? name}" มีอยู่แล้ว`,
    );
  }
  if (result.outcome !== "ok" || !result.value) {
    throw new Error("คำตอบจากฐานข้อมูลไม่ถูกต้อง");
  }

  return mapValue(result.value);
}

/** PATCH /api/option-values/:id */
export async function updateOptionValue(
  client: SupabaseClient,
  valueId: string,
  body: unknown,
): Promise<OptionValueSummary> {
  const record = readRecord(body);

  const { data: current, error: readError } = await client
    .from("option_values")
    .select("id, option_group_id, name, additional_price, is_active")
    .eq("id", valueId)
    .maybeSingle();

  if (readError) throw readError;
  if (!current) throw new MenuAdminNotFoundError("ไม่พบค่าตัวเลือกนี้");

  const row = current as unknown as ValueRow;
  const name =
    record.name === undefined
      ? row.name
      : parseName(record.name, "ชื่อค่าตัวเลือก");
  const additionalPrice =
    record.additionalPrice === undefined
      ? row.additional_price
      : parsePrice(record.additionalPrice, "ราคาบวก");
  const isActive =
    record.isActive === undefined
      ? row.is_active
      : parseBoolean(record.isActive, "สถานะใช้งาน");

  const normalized = normalizeText(name);

  if (normalized.length === 0) {
    throw new InvalidMenuAdminError(
      `ชื่อ "${name}" ไม่เหลือคำที่ใช้จับได้หลัง normalize`,
    );
  }

  const { data, error } = await client.rpc("update_option_value_with_term", {
    p_option_value_id: valueId,
    p_name: name,
    p_normalized_term: normalized,
    p_additional_price: additionalPrice,
    p_is_active: isActive,
  });

  if (error) {
    if (error.code === "23505") {
      throw new DuplicateMenuAdminTermError(
        "มีคำที่ normalize แล้วซ้ำกับข้อมูลเดิม",
      );
    }
    if (error.code === "22023") {
      throw new InvalidMenuAdminError(error.message);
    }
    throw error;
  }

  const result = data as {
    outcome?: string;
    term?: string;
    value?: ValueRow;
  };

  if (result.outcome === "not_found") {
    throw new MenuAdminNotFoundError("ไม่พบค่าตัวเลือกนี้");
  }
  if (result.outcome === "duplicate_term") {
    throw new DuplicateMenuAdminTermError(
      `คำว่า "${result.term ?? name}" มีอยู่แล้ว`,
    );
  }
  if (result.outcome !== "ok" || !result.value) {
    throw new Error("คำตอบจากฐานข้อมูลไม่ถูกต้อง");
  }

  return mapValue(result.value);
}

/** DELETE /api/option-values/:id */
export async function deleteOptionValue(
  client: SupabaseClient,
  valueId: string,
): Promise<void> {
  const { data, error } = await client
    .from("option_values")
    .delete()
    .eq("id", valueId)
    .select("id");

  if (error) throw error;
  if ((data ?? []).length === 0) {
    throw new MenuAdminNotFoundError("ไม่พบค่าตัวเลือกนี้");
  }
}

/** POST /api/priced-terms — เพิ่มคำเรียกให้เมนูหรือค่าตัวเลือก */
export async function createPricedTerm(
  client: SupabaseClient,
  body: unknown,
): Promise<AdminPricedTerm> {
  const record = readRecord(body);
  const parsed = parseTerm(record.term);

  const hasMenu = record.menuId !== undefined && record.menuId !== null;
  const hasValue =
    record.optionValueId !== undefined && record.optionValueId !== null;

  if (hasMenu === hasValue) {
    throw new InvalidMenuAdminError(
      "ต้องระบุ menuId หรือ optionValueId อย่างใดอย่างหนึ่งเท่านั้น",
    );
  }

  const menuId = hasMenu ? parseUuid(record.menuId, "menuId ") : null;
  const optionValueId = hasValue
    ? parseUuid(record.optionValueId, "optionValueId ")
    : null;

  if (menuId) {
    const { data, error } = await client
      .from("menus")
      .select("id")
      .eq("id", menuId)
      .maybeSingle();
    if (error) throw error;
    if (!data) throw new MenuAdminNotFoundError("ไม่พบเมนูนี้");
  } else if (optionValueId) {
    const { data, error } = await client
      .from("option_values")
      .select("id")
      .eq("id", optionValueId)
      .maybeSingle();
    if (error) throw error;
    if (!data) throw new MenuAdminNotFoundError("ไม่พบค่าตัวเลือกนี้");
  }

  const { data: existing, error: existingError } = await client
    .from("priced_terms")
    .select("term")
    .eq("normalized_term", parsed.normalized)
    .maybeSingle();

  if (existingError) throw existingError;
  if (existing) {
    throw new DuplicateMenuAdminTermError(
      `คำว่า "${(existing as { term: string }).term}" มีอยู่แล้ว`,
    );
  }

  const { data, error } = await client
    .from("priced_terms")
    .insert({
      term: parsed.term,
      normalized_term: parsed.normalized,
      menu_id: menuId,
      option_value_id: optionValueId,
    })
    .select("id, term, normalized_term, menu_id, option_value_id")
    .single();

  if (error) {
    if (error.code === "23505") {
      throw new DuplicateMenuAdminTermError(
        "มีคำที่ normalize แล้วซ้ำกับข้อมูลเดิม",
      );
    }
    throw error;
  }

  return mapTerm(data as unknown as TermRow);
}

/** DELETE /api/priced-terms/:id */
export async function deletePricedTerm(
  client: SupabaseClient,
  termId: string,
): Promise<void> {
  const { data, error } = await client
    .from("priced_terms")
    .delete()
    .eq("id", termId)
    .select("id");

  if (error) throw error;
  if ((data ?? []).length === 0) {
    throw new MenuAdminNotFoundError("ไม่พบคำเรียกนี้");
  }
}
