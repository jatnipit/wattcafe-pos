#!/usr/bin/env node
/**
 * นำเข้าเมนูจาก scripts/data/menu-catalog.json ขึ้น Supabase
 *
 * ใช้ service_role key เท่านั้น (ห้ามรันในเบราว์เซอร์)
 *
 * รูปแบบ:
 *   npm run db:import-menus -- --dry-run
 *   npm run db:import-menus
 *
 * ขึ้น production (ต้องใส่ --confirm-production เสมอ):
 *   node --env-file-if-exists=.env.hosted scripts/import-menus.mjs --dry-run
 *   node --env-file-if-exists=.env.hosted scripts/import-menus.mjs --confirm-production
 *
 * สคริปต์จะล้างเมนู/กลุ่มตัวเลือกเดิมทั้งหมดแล้วใส่ข้อมูลจาก catalog ใหม่
 * (order_items เดิมยังอยู่ โดย menu_id จะกลายเป็น null ตาม foreign key)
 * รันซ้ำได้ผลเหมือนเดิม และตรวจความถูกต้องของไฟล์ก่อนแตะฐานข้อมูลทุกครั้ง
 */

import { readFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";

import {
  createAdminClient,
  isLocalSupabaseUrl,
} from "./lib/admin-users.mjs";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const CATALOG_PATH = path.join(HERE, "data", "menu-catalog.json");
const ZERO_UUID = "00000000-0000-0000-0000-000000000000";
const MAX_PRICE_SATANG = 1_000_000;
const MAX_SELECT = 20;
const MAX_TERM_LENGTH = 80;
const GROUP_BLENDED = "ปั่น";
const GROUP_BAG = "ถุง";

const THAI_DIGITS = "๐๑๒๓๔๕๖๗๘๙";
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

const USAGE = `ใช้: npm run db:import-menus -- [options]

ตัวเลือก:
  --dry-run             ตรวจไฟล์และแสดงแผน โดยไม่เชื่อมต่อฐานข้อมูล
  --confirm-production  ยอมเขียนฐานข้อมูลที่ไม่ใช่ Supabase local
  --help                แสดงข้อความนี้

ค่าเริ่มต้นของ npm script อ่าน env จาก .env.local (Supabase local)
สำหรับ production ให้รันตรงด้วย .env.hosted:
  node --env-file-if-exists=.env.hosted scripts/import-menus.mjs --confirm-production`;

function fail(message) {
  console.error(`\n✖ ${message}\n`);
  process.exit(1);
}

function parseArgs(argv) {
  const options = {
    dryRun: false,
    confirmProduction: false,
    help: false,
  };

  for (const arg of argv) {
    if (arg === "--dry-run") {
      options.dryRun = true;
    } else if (arg === "--confirm-production" || arg === "--allow-remote") {
      options.confirmProduction = true;
    } else if (arg === "--help" || arg === "-h") {
      options.help = true;
    } else {
      fail(`ไม่รู้จักตัวเลือก: ${arg}\n\n${USAGE}`);
    }
  }

  return options;
}

/**
 * คัดลอกจาก src/matching/normalize.ts ให้ตรงกันทุกกรณี
 * เพราะสคริปต์รันด้วย Node ตรง ๆ และต้องสร้าง normalized_term ให้ตรงกับแอป
 */
function normalizeText(input) {
  let text = input.normalize("NFC").toLowerCase();

  text = text.replace(/[๐-๙]/g, (digit) =>
    String(THAI_DIGITS.indexOf(digit)),
  );
  text = text.replace(/[\s.,!?;:'"()[\]{}]/g, "");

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

function isRecord(value) {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function toSatang(value, label, errors) {
  if (typeof value !== "number" || !Number.isFinite(value) || value < 0) {
    errors.push(`${label}: ราคาต้องเป็นตัวเลขไม่ติดลบ`);
    return 0;
  }

  const satang = Math.round(value * 100);
  if (Math.abs(satang - value * 100) > 1e-6) {
    errors.push(`${label}: ราคามีทศนิยมเกิน 2 ตำแหน่ง`);
    return 0;
  }
  if (satang > MAX_PRICE_SATANG) {
    errors.push(`${label}: ราคาเกิน ${MAX_PRICE_SATANG} สตางค์`);
    return 0;
  }

  return satang;
}

function readInteger(
  value,
  label,
  { minimum, maximum, fallback, errors },
) {
  if (value === undefined || value === null) return fallback;
  if (
    typeof value !== "number" ||
    !Number.isInteger(value) ||
    value < minimum ||
    value > maximum
  ) {
    errors.push(`${label}: ต้องเป็นจำนวนเต็ม ${minimum}–${maximum}`);
    return fallback;
  }
  return value;
}

function addDedupedTerms(
  ownerLabel,
  canonicalTerm,
  rawTerms,
  owners,
  errors,
  warnings,
) {
  const result = [];
  const seen = new Set();

  for (const rawInput of rawTerms) {
    if (typeof rawInput !== "string") {
      errors.push(`${ownerLabel}: คำเรียกต้องเป็นข้อความ`);
      continue;
    }

    const term = rawInput.trim();

    if (term.length === 0 || term.length > MAX_TERM_LENGTH) {
      errors.push(
        `${ownerLabel}: คำเรียกต้องยาว 1–${MAX_TERM_LENGTH} ตัวอักษร`,
      );
      continue;
    }

    const normalized = normalizeText(term);

    if (normalized.length === 0) {
      errors.push(`${ownerLabel}: "${term}" ไม่เหลือคำที่ใช้จับหลัง normalize`);
      continue;
    }

    if (seen.has(normalized)) {
      if (term !== canonicalTerm) {
        warnings.push(`${ownerLabel}: ข้ามคำซ้ำ "${term}"`);
      }
      continue;
    }
    seen.add(normalized);

    const existing = owners.get(normalized);
    if (existing) {
      errors.push(
        `คำ "${term}" (${ownerLabel}) normalize เป็น "${normalized}" ` +
          `ซ้ำกับ ${existing.owner} ("${existing.raw}")`,
      );
      continue;
    }

    owners.set(normalized, { owner: ownerLabel, raw: term });
    result.push({ term, normalized });
  }

  return result;
}

function buildPlan(catalog) {
  const errors = [];
  const warnings = [];

  if (!isRecord(catalog)) {
    throw new Error("ไฟล์ catalog ต้องเป็น object");
  }
  if (catalog.priceUnit !== "baht") {
    errors.push(`priceUnit ต้องเป็น "baht" (พบ ${JSON.stringify(catalog.priceUnit)})`);
  }
  if (!Array.isArray(catalog.optionGroups) || catalog.optionGroups.length === 0) {
    errors.push("optionGroups ต้องเป็น array ที่ไม่ว่าง");
  }
  if (!Array.isArray(catalog.menus) || catalog.menus.length === 0) {
    errors.push("menus ต้องเป็น array ที่ไม่ว่าง");
  }
  if (!Array.isArray(catalog.defaultOptionGroups)) {
    errors.push("defaultOptionGroups ต้องเป็น array");
  }

  const owners = new Map();
  const planGroups = [];
  const groupByName = new Map();
  const planMenus = [];
  const menuNames = new Set();
  const rawGroups = Array.isArray(catalog.optionGroups)
    ? catalog.optionGroups
    : [];
  const rawMenus = Array.isArray(catalog.menus) ? catalog.menus : [];

  for (const [groupIndex, rawGroup] of rawGroups.entries()) {
    const label = `optionGroups[${groupIndex}]`;

    if (!isRecord(rawGroup)) {
      errors.push(`${label}: ต้องเป็น object`);
      continue;
    }

    const name = typeof rawGroup.name === "string" ? rawGroup.name.trim() : "";
    if (name.length === 0) {
      errors.push(`${label}: ต้องมีชื่อกลุ่ม`);
      continue;
    }
    if (groupByName.has(name)) {
      errors.push(`ชื่อกลุ่มตัวเลือกซ้ำ: ${name}`);
      continue;
    }

    const isRequired =
      rawGroup.isRequired === undefined ? false : rawGroup.isRequired;
    if (typeof isRequired !== "boolean") {
      errors.push(`${name}: isRequired ต้องเป็น true หรือ false`);
    }

    const minSelect = readInteger(rawGroup.minSelect, `${name}: minSelect`, {
      minimum: 0,
      maximum: MAX_SELECT,
      fallback: 0,
      errors,
    });
    const maxSelect = readInteger(rawGroup.maxSelect, `${name}: maxSelect`, {
      minimum: 1,
      maximum: MAX_SELECT,
      fallback: 1,
      errors,
    });

    if (maxSelect < minSelect) {
      errors.push(`${name}: maxSelect ต้องไม่น้อยกว่า minSelect`);
    }
    if (isRequired === true && minSelect < 1) {
      errors.push(`${name}: กลุ่มที่บังคับเลือกต้องมี minSelect อย่างน้อย 1`);
    }

    const values = [];
    const valueNames = new Set();
    const rawValues = Array.isArray(rawGroup.values) ? rawGroup.values : [];

    if (rawValues.length === 0) {
      errors.push(`${name}: values ต้องเป็น array ที่ไม่ว่าง`);
    }

    for (const [valueIndex, rawValue] of rawValues.entries()) {
      const valueLabel = `${name}.values[${valueIndex}]`;

      if (!isRecord(rawValue)) {
        errors.push(`${valueLabel}: ต้องเป็น object`);
        continue;
      }

      const valueName =
        typeof rawValue.name === "string" ? rawValue.name.trim() : "";
      if (
        valueName.length === 0 ||
        valueName.length > 80
      ) {
        errors.push(`${valueLabel}: ชื่อค่าตัวเลือกต้องยาว 1–80 ตัวอักษร`);
        continue;
      }
      if (valueNames.has(valueName)) {
        errors.push(`${name}: ชื่อค่าตัวเลือกซ้ำ: ${valueName}`);
        continue;
      }
      valueNames.add(valueName);

      const rawTerms = Array.isArray(rawValue.terms) ? rawValue.terms : [];
      if (!Array.isArray(rawValue.terms)) {
        errors.push(`${name}/${valueName}: terms ต้องเป็น array`);
      }

      const terms = addDedupedTerms(
        `ตัวเลือก ${name}/${valueName}`,
        valueName,
        [valueName, ...rawTerms],
        owners,
        errors,
        warnings,
      );

      values.push({
        name: valueName,
        additionalPrice: toSatang(
          rawValue.additionalPrice ?? 0,
          `${name}/${valueName}`,
          errors,
        ),
        isActive: true,
        terms,
      });
    }

    const group = {
      name,
      isRequired: isRequired === true,
      minSelect,
      maxSelect,
      values,
    };

    planGroups.push(group);
    groupByName.set(name, group);
  }

  for (const [menuIndex, rawMenu] of rawMenus.entries()) {
    const label = `menus[${menuIndex}]`;

    if (!isRecord(rawMenu)) {
      errors.push(`${label}: ต้องเป็น object`);
      continue;
    }

    const name = typeof rawMenu.name === "string" ? rawMenu.name.trim() : "";
    if (name.length === 0 || name.length > 80) {
      errors.push(`${label}: ชื่อเมนูต้องยาว 1–80 ตัวอักษร`);
      continue;
    }
    if (menuNames.has(name)) {
      errors.push(`ชื่อเมนูซ้ำ: ${name}`);
      continue;
    }
    menuNames.add(name);

    const rawAliases = Array.isArray(rawMenu.aliases) ? rawMenu.aliases : [];
    if (rawMenu.aliases !== undefined && !Array.isArray(rawMenu.aliases)) {
      errors.push(`${name}: aliases ต้องเป็น array`);
    }

    const basePrice = toSatang(rawMenu.basePrice, `${name}: basePrice`, errors);
    const blendedPrice =
      rawMenu.blendedPrice === undefined || rawMenu.blendedPrice === null
        ? null
        : toSatang(rawMenu.blendedPrice, `${name}: blendedPrice`, errors);
    const bagPrice =
      rawMenu.bagPrice === undefined || rawMenu.bagPrice === null
        ? null
        : toSatang(rawMenu.bagPrice, `${name}: bagPrice`, errors);

    if (blendedPrice !== null && blendedPrice < basePrice) {
      errors.push(`${name}: blendedPrice ต้องไม่น้อยกว่า basePrice`);
    }
    if (bagPrice !== null && bagPrice < basePrice) {
      errors.push(`${name}: bagPrice ต้องไม่น้อยกว่า basePrice`);
    }

    const terms = addDedupedTerms(
      `เมนู ${name}`,
      name,
      [name, ...rawAliases],
      owners,
      errors,
      warnings,
    );

    planMenus.push({
      name,
      basePrice,
      blendedPrice,
      bagPrice,
      terms,
    });
  }

  const defaultGroupNames = Array.isArray(catalog.defaultOptionGroups)
    ? catalog.defaultOptionGroups
    : [];

  for (const groupName of defaultGroupNames) {
    if (!groupByName.has(groupName)) {
      errors.push(`defaultOptionGroups อ้างถึงกลุ่มที่ไม่มี: ${groupName}`);
    }
  }

  const links = [];

  for (const menu of planMenus) {
    const groupNames = [...new Set(defaultGroupNames)];

    if (menu.blendedPrice !== null) {
      if (!groupByName.has(GROUP_BLENDED)) {
        errors.push(
          `${menu.name}: มี blendedPrice แต่ไม่มีกลุ่ม "${GROUP_BLENDED}"`,
        );
      } else {
        groupNames.push(GROUP_BLENDED);
      }
    }

    if (menu.bagPrice !== null) {
      if (!groupByName.has(GROUP_BAG)) {
        errors.push(`${menu.name}: มี bagPrice แต่ไม่มีกลุ่ม "${GROUP_BAG}"`);
      } else {
        groupNames.push(GROUP_BAG);
      }
    }

    for (const groupName of new Set(groupNames)) {
      const group = groupByName.get(groupName);
      if (!group) continue;

      let priceOverride = null;
      let desiredDelta = null;

      if (groupName === GROUP_BLENDED && menu.blendedPrice !== null) {
        desiredDelta = menu.blendedPrice - menu.basePrice;
      } else if (groupName === GROUP_BAG && menu.bagPrice !== null) {
        desiredDelta = menu.bagPrice - menu.basePrice;
      }

      if (desiredDelta !== null) {
        if (desiredDelta < 0) {
          errors.push(`${menu.name}/${groupName}: ส่วนต่างราคาต้องไม่ติดลบ`);
          continue;
        }
        if (group.values.length !== 1) {
          errors.push(
            `${menu.name}/${groupName}: price_override ใช้ได้เฉพาะกลุ่มที่มีค่าตัวเลือกเดียว`,
          );
          continue;
        }

        const baseAdditionalPrice = group.values[0].additionalPrice;
        if (desiredDelta !== baseAdditionalPrice) {
          priceOverride = desiredDelta;
        }
      }

      links.push({
        menuName: menu.name,
        groupName,
        priceOverride,
      });
    }
  }

  if (errors.length > 0) {
    throw new Error(`ไฟล์ catalog ไม่ถูกต้อง:\n- ${errors.join("\n- ")}`);
  }

  return {
    menus: planMenus,
    optionGroups: planGroups,
    links,
    overrides: links.filter((link) => link.priceOverride !== null),
    warnings,
    counts: {
      menus: planMenus.length,
      optionGroups: planGroups.length,
      optionValues: planGroups.reduce(
        (sum, group) => sum + group.values.length,
        0,
      ),
      links: links.length,
      terms: owners.size,
    },
  };
}

function printPlan(plan) {
  console.log("• สรุปแผนนำเข้าเมนู");
  console.log(`  เมนู: ${plan.counts.menus}`);
  console.log(
    `  กลุ่มตัวเลือก: ${plan.counts.optionGroups} (ค่าตัวเลือก ${plan.counts.optionValues})`,
  );
  console.log(`  การผูกเมนู-กลุ่ม: ${plan.counts.links}`);
  console.log(`  คำเรียก (normalized ไม่ซ้ำ): ${plan.counts.terms}`);

  if (plan.overrides.length > 0) {
    console.log("  price_override:");
    for (const override of plan.overrides) {
      console.log(
        `    - ${override.menuName} / ${override.groupName}: ${override.priceOverride} สตางค์`,
      );
    }
  }

  for (const warning of plan.warnings) {
    console.log(`  ⚠ ${warning}`);
  }
}

function tableCount(result, tableName) {
  if (result.error) {
    throw new Error(`อ่านจำนวน ${tableName} ไม่สำเร็จ: ${result.error.message}`);
  }
  return result.count ?? 0;
}

async function applyPlan(supabase, plan) {
  const clearMenus = await supabase
    .from("menus")
    .delete()
    .neq("id", ZERO_UUID);
  if (clearMenus.error) {
    throw new Error(`ล้างเมนูเดิมไม่สำเร็จ: ${clearMenus.error.message}`);
  }

  const clearGroups = await supabase
    .from("option_groups")
    .delete()
    .neq("id", ZERO_UUID);
  if (clearGroups.error) {
    throw new Error(`ล้างกลุ่มตัวเลือกเดิมไม่สำเร็จ: ${clearGroups.error.message}`);
  }

  const menusInsert = await supabase
    .from("menus")
    .insert(
      plan.menus.map((menu) => ({
        name: menu.name,
        base_price: menu.basePrice,
        is_available: true,
      })),
    )
    .select("id, name");
  if (menusInsert.error) {
    throw new Error(`เพิ่มเมนูไม่สำเร็จ: ${menusInsert.error.message}`);
  }

  const menuIdByName = new Map(
    (menusInsert.data ?? []).map((row) => [row.name, row.id]),
  );
  if (menuIdByName.size !== plan.menus.length) {
    throw new Error("จำนวนเมนูที่เพิ่มไม่ตรงกับแผน");
  }

  const groupsInsert = await supabase
    .from("option_groups")
    .insert(
      plan.optionGroups.map((group) => ({
        name: group.name,
        is_required: group.isRequired,
        min_select: group.minSelect,
        max_select: group.maxSelect,
      })),
    )
    .select("id, name");
  if (groupsInsert.error) {
    throw new Error(`เพิ่มกลุ่มตัวเลือกไม่สำเร็จ: ${groupsInsert.error.message}`);
  }

  const groupIdByName = new Map(
    (groupsInsert.data ?? []).map((row) => [row.name, row.id]),
  );
  if (groupIdByName.size !== plan.optionGroups.length) {
    throw new Error("จำนวนกลุ่มตัวเลือกที่เพิ่มไม่ตรงกับแผน");
  }

  const valueRows = plan.optionGroups.flatMap((group) =>
    group.values.map((value) => ({
      option_group_id: groupIdByName.get(group.name),
      name: value.name,
      additional_price: value.additionalPrice,
      is_active: value.isActive,
    })),
  );

  const valuesInsert = await supabase
    .from("option_values")
    .insert(valueRows)
    .select("id, option_group_id, name");
  if (valuesInsert.error) {
    throw new Error(`เพิ่มค่าตัวเลือกไม่สำเร็จ: ${valuesInsert.error.message}`);
  }

  const valueIdByKey = new Map(
    (valuesInsert.data ?? []).map((row) => [
      `${row.option_group_id}:${row.name}`,
      row.id,
    ]),
  );
  if (valueIdByKey.size !== plan.counts.optionValues) {
    throw new Error("จำนวนค่าตัวเลือกที่เพิ่มไม่ตรงกับแผน");
  }

  const linkRows = plan.links.map((link) => ({
    menu_id: menuIdByName.get(link.menuName),
    option_group_id: groupIdByName.get(link.groupName),
    price_override: link.priceOverride,
  }));

  const linksInsert = await supabase
    .from("menu_option_groups")
    .insert(linkRows);
  if (linksInsert.error) {
    throw new Error(`ผูกกลุ่มตัวเลือกไม่สำเร็จ: ${linksInsert.error.message}`);
  }

  const termRows = [];

  for (const menu of plan.menus) {
    const menuId = menuIdByName.get(menu.name);
    for (const term of menu.terms) {
      termRows.push({
        term: term.term,
        normalized_term: term.normalized,
        menu_id: menuId,
        option_value_id: null,
      });
    }
  }

  for (const group of plan.optionGroups) {
    const groupId = groupIdByName.get(group.name);
    for (const value of group.values) {
      const optionValueId = valueIdByKey.get(`${groupId}:${value.name}`);
      for (const term of value.terms) {
        termRows.push({
          term: term.term,
          normalized_term: term.normalized,
          menu_id: null,
          option_value_id: optionValueId,
        });
      }
    }
  }

  const termsInsert = await supabase.from("priced_terms").insert(termRows);
  if (termsInsert.error) {
    throw new Error(`เพิ่มคำเรียกไม่สำเร็จ: ${termsInsert.error.message}`);
  }

  const [menuCount, groupCount, valueCount, linkCount, termCount, overrideRows] =
    await Promise.all([
      supabase.from("menus").select("*", { count: "exact", head: true }),
      supabase.from("option_groups").select("*", { count: "exact", head: true }),
      supabase.from("option_values").select("*", { count: "exact", head: true }),
      supabase
        .from("menu_option_groups")
        .select("*", { count: "exact", head: true }),
      supabase.from("priced_terms").select("*", { count: "exact", head: true }),
      supabase
        .from("menu_option_groups")
        .select("menu_id, option_group_id")
        .not("price_override", "is", null),
    ]);

  if (overrideRows.error) {
    throw new Error(
      `ตรวจ price_override ไม่สำเร็จ: ${overrideRows.error.message}`,
    );
  }

  const actualCounts = {
    menus: tableCount(menuCount, "menus"),
    optionGroups: tableCount(groupCount, "option_groups"),
    optionValues: tableCount(valueCount, "option_values"),
    links: tableCount(linkCount, "menu_option_groups"),
    terms: tableCount(termCount, "priced_terms"),
  };
  const overrideCount = (overrideRows.data ?? []).length;

  for (const key of Object.keys(plan.counts)) {
    const expected = plan.counts[key];
    const actual = actualCounts[key];

    if (actual !== expected) {
      throw new Error(
        `ตรวจสอบยอดไม่ตรง: ${key} คาดว่า ${expected} แต่พบ ${actual}`,
      );
    }
  }

  if (overrideCount !== plan.overrides.length) {
    throw new Error(
      `ตรวจสอบ price_override ไม่ตรง: คาดว่า ${plan.overrides.length} แต่พบ ${overrideCount}`,
    );
  }
}

async function main() {
  const options = parseArgs(process.argv.slice(2));

  if (options.help) {
    console.log(USAGE);
    return;
  }

  const rawCatalog = await readFile(CATALOG_PATH, "utf8");
  let catalog;

  try {
    catalog = JSON.parse(rawCatalog);
  } catch (error) {
    throw new Error(
      `อ่าน JSON ไม่สำเร็จ: ${error instanceof Error ? error.message : String(error)}`,
    );
  }

  const plan = buildPlan(catalog);

  if (options.dryRun) {
    printPlan(plan);
    console.log("\n✔ ตรวจไฟล์ผ่าน (dry-run ยังไม่เขียนฐานข้อมูล)\n");
    return;
  }

  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const serviceRoleKey = process.env.SUPABASE_SERVICE_ROLE_KEY;

  if (!url || !serviceRoleKey) {
    fail(
      "ไม่พบ NEXT_PUBLIC_SUPABASE_URL หรือ SUPABASE_SERVICE_ROLE_KEY\n" +
        "  local: npm run db:import-menus\n" +
        "  production: node --env-file-if-exists=.env.hosted scripts/import-menus.mjs --confirm-production\n" +
        "  ตรวจไฟล์ก่อนโดยไม่ต้องใช้ env: npm run db:import-menus -- --dry-run",
    );
  }

  const local = isLocalSupabaseUrl(url);

  if (!local && !options.confirmProduction) {
    fail(
      "URL นี้ไม่ใช่ Supabase local\n" +
        "  ถ้าตั้งใจเขียนขึ้น production ให้ใส่ --confirm-production\n" +
        "  แนะนำให้รัน --dry-run ตรวจไฟล์ก่อนทุกครั้ง",
    );
  }

  const supabase = createAdminClient(url, serviceRoleKey);

  console.log(
    `• เป้าหมาย: ${local ? "Supabase local" : "Supabase production/hosted"}`,
  );
  printPlan(plan);
  console.log("\n• กำลังล้างเมนูเดิมและนำเข้าข้อมูลใหม่...");

  try {
    await applyPlan(supabase, plan);
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    throw new Error(
      `${message}\nข้อมูลอาจถูกเขียนไปบางส่วน — แก้สาเหตุแล้วรันสคริปต์ซ้ำได้`,
    );
  }

  console.log(
    `\n✔ นำเข้าเมนูสำเร็จ: ${plan.counts.menus} เมนู, ` +
      `${plan.counts.optionGroups} กลุ่มตัวเลือก, ` +
      `${plan.counts.optionValues} ค่าตัวเลือก, ` +
      `${plan.counts.links} การผูก, ` +
      `${plan.counts.terms} คำเรียก, ` +
      `${plan.overrides.length} price_override\n`,
  );
}

main().catch((error) => {
  fail(error instanceof Error ? error.message : String(error));
});
