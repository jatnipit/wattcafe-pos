import type { SupabaseClient } from "@supabase/supabase-js";

import { normalizeText } from "@/src/matching/normalize";

const MAX_MENUS_PER_REQUEST = 100;
const MAX_NAME_LENGTH = 80;
const MAX_BASE_PRICE = 1_000_000;

export type NewMenuInput = {
  name: string;
  basePrice: number;
  isAvailable: boolean;
};

export type CreatedMenu = {
  id: string;
  name: string;
  basePrice: number;
  isAvailable: boolean;
  normalizedTerm: string;
};

export class InvalidMenuError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "InvalidMenuError";
  }
}

export class DuplicateMenuTermError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "DuplicateMenuTermError";
  }
}

type ExistingTermRow = {
  term: string;
  normalized_term: string;
};

type CreatedMenuRow = {
  id: string;
  name: string;
  base_price: number;
  is_available: boolean;
  normalized_term: string;
};

/** ชื่อที่แสดงตัดช่องว่างหัวท้ายและยุบช่องว่างซ้อนให้เหลือหนึ่งช่อง */
export function normalizeMenuName(value: string): string {
  return value.trim().replace(/\s+/g, " ");
}

function parseNewMenus(input: unknown): NewMenuInput[] {
  if (!Array.isArray(input)) {
    throw new InvalidMenuError("menus ต้องเป็น array");
  }

  if (input.length === 0) {
    throw new InvalidMenuError("menus ต้องมีอย่างน้อยหนึ่งรายการ");
  }

  if (input.length > MAX_MENUS_PER_REQUEST) {
    throw new InvalidMenuError(
      `เพิ่มได้ครั้งละไม่เกิน ${MAX_MENUS_PER_REQUEST} เมนู`,
    );
  }

  const menus: NewMenuInput[] = [];

  for (const [index, raw] of input.entries()) {
    if (typeof raw !== "object" || raw === null || Array.isArray(raw)) {
      throw new InvalidMenuError(`รายการที่ ${index + 1} ต้องเป็น object`);
    }

    const record = raw as Record<string, unknown>;
    const name =
      typeof record.name === "string" ? normalizeMenuName(record.name) : "";

    if (name.length === 0 || name.length > MAX_NAME_LENGTH) {
      throw new InvalidMenuError(
        `ชื่อเมนูต้องยาว 1–${MAX_NAME_LENGTH} ตัวอักษร (รายการที่ ${index + 1})`,
      );
    }

    const basePrice = record.basePrice ?? 0;
    if (
      typeof basePrice !== "number" ||
      !Number.isInteger(basePrice) ||
      basePrice < 0 ||
      basePrice > MAX_BASE_PRICE
    ) {
      throw new InvalidMenuError(
        `basePrice ต้องเป็นจำนวนเต็ม 0–${MAX_BASE_PRICE} สตางค์ (รายการที่ ${index + 1})`,
      );
    }

    const isAvailable = record.isAvailable ?? true;
    if (typeof isAvailable !== "boolean") {
      throw new InvalidMenuError(
        `isAvailable ต้องเป็น true หรือ false (รายการที่ ${index + 1})`,
      );
    }

    menus.push({ name, basePrice, isAvailable });
  }

  // ตรวจคำซ้ำภายในคำขอเดียวกันก่อนแตะฐานข้อมูล
  const seen = new Map<string, string>();
  for (const menu of menus) {
    const normalized = normalizeText(menu.name);

    if (normalized.length === 0) {
      throw new InvalidMenuError(
        `ชื่อเมนู "${menu.name}" ไม่เหลือคำที่ใช้จับได้หลัง normalize`,
      );
    }

    const previous = seen.get(normalized);
    if (previous) {
      throw new DuplicateMenuTermError(
        `คำว่า "${previous}" กับ "${menu.name}" normalize แล้วซ้ำกัน`,
      );
    }

    seen.set(normalized, menu.name);
  }

  return menus;
}

/**
 * เพิ่มเมนูหลายรายการพร้อม priced term ของชื่อเมนูในทรานแซกชันเดียว
 *
 * ตรวจคำซ้ำก่อนเรียกฐานข้อมูลเพื่อให้ได้ข้อความที่อ่านรู้เรื่อง
 * แต่ฐานข้อมูลยังมี unique constraint เป็นด่านสุดท้ายเมื่อมีคำขอแข่งกัน
 */
export async function createMenus(
  service: SupabaseClient,
  input: unknown,
): Promise<CreatedMenu[]> {
  const menus = parseNewMenus(input);
  const normalizedTerms = menus.map((menu) => normalizeText(menu.name));

  const { data: existingData, error: existingError } = await service
    .from("priced_terms")
    .select("term, normalized_term")
    .in("normalized_term", normalizedTerms);

  if (existingError) throw existingError;

  const existing = (existingData ?? []) as ExistingTermRow[];
  if (existing.length > 0) {
    const terms = existing.map((row) => `"${row.term}"`).join(", ");
    throw new DuplicateMenuTermError(`คำเหล่านี้มีอยู่แล้ว: ${terms}`);
  }

  const { data, error } = await service.rpc("create_menus_with_terms", {
    p_items: menus.map((menu, index) => ({
      name: menu.name,
      base_price: menu.basePrice,
      is_available: menu.isAvailable,
      normalized_term: normalizedTerms[index],
    })),
  });

  if (error) {
    if (error.code === "23505") {
      throw new DuplicateMenuTermError(
        "มีคำที่ normalize แล้วซ้ำกับข้อมูลเดิม",
      );
    }
    if (error.code === "22023") {
      throw new InvalidMenuError(error.message);
    }
    throw error;
  }

  return ((data ?? []) as CreatedMenuRow[]).map((row) => ({
    id: row.id,
    name: row.name,
    basePrice: row.base_price,
    isAvailable: row.is_available,
    normalizedTerm: row.normalized_term,
  }));
}
