#!/usr/bin/env node
/**
 * จำลอง LINE webhook เข้า dev server บนเครื่อง
 *
 * เหตุผล: LINE Messaging API มี webhook URL ได้ชุดเดียว ซึ่ง production ชี้ไปที่
 * Worker บน cloud ข้อความจริงจึงไม่ถึง Supabase local ตัวช่วยนี้สร้าง payload
 * รูปร่างเดียวกับที่ LINE ส่ง เซ็นลายเซ็นด้วย LINE_CHANNEL_SECRET ตัวเดียวกับ
 * dev server แล้ว POST เข้า /api/line/webhook จริง
 *
 * สิ่งที่ได้: ตรวจ route handler, ลายเซ็น, การอ่าน dictionary, matcher, การรวม
 * ข้อความ 10 วินาที, และกระดานออเดอร์ โดยไม่ต้องแตะ LINE console
 *
 * ใช้:
 *   npm run dev:line-sim
 *   npm run dev:line-sim -- --seed "ชา:2500,ชาไทย:3000,ชาเขียว:3100,โกโก้:3500,โกโก้ปั่น:4200"
 *   npm run dev:line-sim -- --text "โกโก้ปั่น 2 แก้ว"
 *   npm run dev:line-sim -- --group
 *   npm run dev:line-sim -- --cleanup
 */

import { createHmac, randomUUID } from "node:crypto";

import { createClient } from "@supabase/supabase-js";

const DEFAULT_TARGET_URL = "http://localhost:3000";
const TEST_PREFIX = "ทดสอบ";
const SENDER_PREFIX = "Udev-";
const EVENT_PREFIX = "dev-";

/** เมนูค่าเริ่มต้นที่ชื่อคาบเกี่ยวกัน ใช้ prefix ทดสอบเพื่อลบได้ปลอดภัย */
const DEFAULT_MENUS = [
  { name: "ทดสอบชา", basePrice: 2500 },
  { name: "ทดสอบชาไทย", basePrice: 3000 },
  { name: "ทดสอบชาเขียว", basePrice: 3100 },
  { name: "ทดสอบโกโก้", basePrice: 3500 },
  { name: "ทดสอบโกโก้ปั่น", basePrice: 4200 },
];

/** คำลงท้ายที่ normalize ตัดออก ต้องตรงกับ src/matching/normalize.ts */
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

function fail(message) {
  console.error(`\n✖ ${message}\n`);
  process.exit(1);
}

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

function isLocalHost(hostname) {
  return (
    hostname === "localhost" ||
    hostname === "127.0.0.1" ||
    hostname === "::1" ||
    hostname === "[::1]"
  );
}

function assertLocalUrl(value, allowRemote, label) {
  let url;
  try {
    url = new URL(value);
  } catch {
    fail(`${label} URL ไม่ถูกต้อง: ${value}`);
  }

  if (!allowRemote && !isLocalHost(url.hostname)) {
    fail(
      `${label} URL ไม่ใช่ local (${url.hostname}) — หยุดเพื่อกันเขียน production\n` +
        `ถ้าแน่ใจว่าเป็นเครื่องที่ต้องการ ให้เพิ่ม --allow-remote`,
    );
  }
}

function parseArgs(argv) {
  const options = {
    url: DEFAULT_TARGET_URL,
    seed: null,
    texts: [],
    group: false,
    cleanup: false,
    cleanupOnly: false,
    allowRemote: false,
    help: false,
  };

  for (let index = 0; index < argv.length; index += 1) {
    const arg = argv[index];

    switch (arg) {
      case "--url":
        options.url = argv[index + 1] ?? "";
        index += 1;
        if (!options.url) fail("--url ต้องมีค่า");
        break;
      case "--seed":
        options.seed = argv[index + 1] ?? "";
        index += 1;
        if (!options.seed) fail("--seed ต้องมีค่า เช่น \"ชา:2500,ชาไทย:3000\"");
        break;
      case "--text":
        options.texts.push(argv[index + 1] ?? "");
        index += 1;
        if (!options.texts.at(-1)) fail("--text ต้องมีข้อความ");
        break;
      case "--group":
        options.group = true;
        break;
      case "--cleanup":
        options.cleanup = true;
        break;
      case "--cleanup-only":
        options.cleanupOnly = true;
        break;
      case "--allow-remote":
        options.allowRemote = true;
        break;
      case "--help":
      case "-h":
        options.help = true;
        break;
      default:
        fail(`ไม่รู้จักตัวเลือก: ${arg}\nดูวิธีใช้ด้วย --help`);
    }
  }

  return options;
}

function parseSeed(value) {
  return value.split(",").map((entry, index) => {
    const trimmed = entry.trim();
    if (!trimmed) fail(`--seed รายการที่ ${index + 1} ว่าง`);

    const separator = trimmed.lastIndexOf(":");
    const name = (separator >= 0 ? trimmed.slice(0, separator) : trimmed).trim();
    const priceText = separator >= 0 ? trimmed.slice(separator + 1).trim() : "0";
    const basePrice = Number(priceText);

    if (!name) fail(`--seed รายการที่ ${index + 1} ไม่มีชื่อเมนู`);
    if (!Number.isInteger(basePrice) || basePrice < 0) {
      fail(
        `--seed "${trimmed}" ราคาต้องเป็นจำนวนเต็มหน่วยสตางค์ (0 ขึ้นไป)`,
      );
    }

    return { name, basePrice };
  });
}

function formatBaht(satang) {
  return (satang / 100).toFixed(2);
}

function optionNames(snapshot) {
  if (!Array.isArray(snapshot)) return [];

  return snapshot.flatMap((option) => {
    if (typeof option !== "object" || option === null) return [];
    const name = option.name;
    return typeof name === "string" ? [name] : [];
  });
}

function textEvent({ eventId, userId, text, timestamp }) {
  return {
    type: "message",
    webhookEventId: eventId,
    timestamp,
    source: { type: "user", userId },
    message: { type: "text", id: `msg-${eventId}`, text },
  };
}

function printHelp() {
  console.log(`
จำลอง LINE webhook เข้า dev server

  npm run dev:line-sim [ตัวเลือก]

ตัวเลือก:
  --seed "ชื่อ:ราคา,..."  เมนูที่ต้องการให้มีก่อนส่ง (ราคาเป็นสตางค์)
                          ค่าเริ่มต้น: ${DEFAULT_MENUS.map((menu) => menu.name).join(", ")}
  --text "ข้อความ"        ส่งข้อความนี้แทนชุดเริ่มต้น (ใส่ซ้ำได้)
  --group                 เพิ่มเคสส่งสองข้อความห่างกัน 2 วินาที ต้องได้ใบเดียว
  --url <url>             ปลายทางของ dev server (ค่าเริ่มต้น ${DEFAULT_TARGET_URL})
  --cleanup               ลบเมนู/ออเดอร์ทดสอบหลังจบ
  --cleanup-only          ลบข้อมูลทดสอบแล้วจบ ไม่ส่งข้อความ
  --allow-remote          อนุญาต Supabase/dev server ที่ไม่ใช่ local (ระวัง!)
  -h, --help              แสดงข้อความนี้

ตัวอย่าง:
  npm run dev:line-sim
  npm run dev:line-sim -- --seed "ชา:2500,ชาไทย:3000,ชาเขียว:3100,โกโก้:3500,โกโก้ปั่น:4200"
  npm run dev:line-sim -- --text "โกโก้ปั่น 2 แก้ว" --text "ชาไทย 1 แก้ว"
  npm run dev:line-sim -- --cleanup-only
`);
}

/** สร้างเมนูที่ยังไม่มีผ่านฟังก์ชันเดียวกับ API (menus + priced_terms) */
async function ensureMenus(service, seed) {
  const normalized = seed.map((menu) => normalizeText(menu.name));
  const empty = seed.find((_, index) => normalized[index].length === 0);
  if (empty) {
    fail(`ชื่อเมนู "${empty.name}" ไม่เหลือคำที่ใช้จับได้หลัง normalize`);
  }

  const { data: existing, error: readError } = await service
    .from("priced_terms")
    .select("normalized_term")
    .in("normalized_term", normalized);

  if (readError) {
    fail(`อ่าน priced_terms ไม่สำเร็จ: ${readError.message}`);
  }

  const existingTerms = new Set(
    ((existing ?? [])).map((row) => row.normalized_term),
  );
  const missing = seed.filter((_, index) => !existingTerms.has(normalized[index]));

  let createdMenuIds = [];

  if (missing.length > 0) {
    const { data, error } = await service.rpc("create_menus_with_terms", {
      p_items: missing.map((menu) => ({
        name: menu.name,
        base_price: menu.basePrice,
        is_available: true,
        normalized_term: normalizeText(menu.name),
      })),
    });

    if (error) {
      fail(`สร้างเมนูทดสอบไม่สำเร็จ: ${error.message}`);
    }

    createdMenuIds = ((data ?? [])).map((row) => row.id);
  }

  // เมนูที่เคยถูกปิดหรือตั้งราคาไว้จากรอบก่อนต้องตรงกับ seed ก่อนส่งข้อความ
  for (const menu of seed) {
    const { error: updateError } = await service
      .from("menus")
      .update({ base_price: menu.basePrice, is_available: true })
      .eq("name", menu.name);

    if (updateError) {
      fail(`ปรับเมนู "${menu.name}" ไม่สำเร็จ: ${updateError.message}`);
    }
  }

  console.log(
    `เมนูพร้อมใช้ ${seed.length} รายการ ` +
      `(สร้างใหม่ ${createdMenuIds.length}, ใช้ของเดิมและปรับราคา ` +
      `${seed.length - createdMenuIds.length})`,
  );

  return { createdMenuIds };
}

async function postWebhook({ targetUrl, channelSecret, events }) {
  const rawBody = JSON.stringify({ destination: "dev", events });
  const signature = createHmac("sha256", channelSecret)
    .update(rawBody, "utf8")
    .digest("base64");

  let response;
  try {
    response = await fetch(
      `${targetUrl.replace(/\/$/, "")}/api/line/webhook`,
      {
        method: "POST",
        headers: {
          "content-type": "application/json",
          "x-line-signature": signature,
        },
        body: rawBody,
      },
    );
  } catch (error) {
    fail(
      `เชื่อมต่อ dev server ไม่ได้ (${targetUrl}): ` +
        `${error instanceof Error ? error.message : String(error)}\n` +
        `ตรวจว่าเปิด npm run dev อยู่`,
    );
  }

  const text = await response.text();

  if (!response.ok) {
    fail(
      `webhook ตอบ ${response.status}: ${text}\n` +
        `ถ้า 400 ตรวจว่า LINE_CHANNEL_SECRET ใน .env.local ตรงกับ dev server`,
    );
  }

  try {
    return JSON.parse(text);
  } catch {
    fail(`webhook ตอบไม่ใช่ JSON: ${text}`);
  }
}

async function loadResults(service, userIds) {
  const { data: orderRows, error: orderError } = await service
    .from("orders")
    .select("id, order_number, status, sender_line_user_id")
    .in("sender_line_user_id", userIds)
    .order("created_at", { ascending: true });

  if (orderError) fail(`อ่าน orders ไม่สำเร็จ: ${orderError.message}`);

  const orders = orderRows ?? [];
  const itemsByOrder = new Map();
  const messagesByOrder = new Map();

  if (orders.length === 0) {
    return { orders, itemsByOrder, messagesByOrder };
  }

  const orderIds = orders.map((order) => order.id);
  const [itemsResult, messagesResult] = await Promise.all([
    service
      .from("order_items")
      .select("order_id, name, quantity, unit_price, line_total, options_snapshot")
      .in("order_id", orderIds)
      .order("created_at", { ascending: true }),
    service
      .from("messages")
      .select("order_id, body, sent_at")
      .in("order_id", orderIds)
      .order("sent_at", { ascending: true }),
  ]);

  if (itemsResult.error) {
    fail(`อ่าน order_items ไม่สำเร็จ: ${itemsResult.error.message}`);
  }
  if (messagesResult.error) {
    fail(`อ่าน messages ไม่สำเร็จ: ${messagesResult.error.message}`);
  }

  for (const item of itemsResult.data ?? []) {
    const list = itemsByOrder.get(item.order_id) ?? [];
    list.push(item);
    itemsByOrder.set(item.order_id, list);
  }

  for (const message of messagesResult.data ?? []) {
    const list = messagesByOrder.get(message.order_id) ?? [];
    list.push(message);
    messagesByOrder.set(message.order_id, list);
  }

  return { orders, itemsByOrder, messagesByOrder };
}

function printResults({ orders, itemsByOrder, messagesByOrder }) {
  console.log("\nออเดอร์ที่สร้าง:");

  if (orders.length === 0) {
    console.log("  (ไม่พบออเดอร์)");
    return;
  }

  for (const order of orders) {
    console.log(
      `\n  ${order.order_number} [${order.status}] ${order.sender_line_user_id}`,
    );

    for (const message of messagesByOrder.get(order.id) ?? []) {
      console.log(`    ข้อความ: "${message.body}"`);
    }

    const items = itemsByOrder.get(order.id) ?? [];

    if (items.length === 0) {
      console.log("    (ไม่มีรายการ)");
    }

    for (const item of items) {
      const options = optionNames(item.options_snapshot);
      const optionText = options.length > 0 ? ` + ${options.join(", ")}` : "";
      console.log(
        `    - ${item.name}${optionText} ×${item.quantity} ` +
          `@ ${formatBaht(item.unit_price)} = ${formatBaht(item.line_total)}`,
      );
    }

    const total = items.reduce((sum, item) => sum + item.line_total, 0);
    console.log(`    รวม ${formatBaht(total)} บาท`);
  }
}

function verifyResults(
  { orders, itemsByOrder, messagesByOrder },
  scenario,
  groupEntries,
  groupSender,
) {
  let problems = 0;
  const orderBySender = new Map(
    orders.map((order) => [order.sender_line_user_id, order]),
  );

  for (const entry of scenario) {
    if (!entry.expected) continue;

    const order = orderBySender.get(entry.userId);
    if (!order) {
      console.log(`✖ ไม่พบออเดอร์ของ "${entry.event.message.text}"`);
      problems += 1;
      continue;
    }

    const items = itemsByOrder.get(order.id) ?? [];
    const item = items[0];
    const matched =
      items.length === 1 &&
      item.name === entry.expected.name &&
      item.unit_price === entry.expected.price;

    if (!matched) {
      console.log(
        `✖ "${entry.event.message.text}" ควรได้ ${entry.expected.name} ` +
          `@ ${formatBaht(entry.expected.price)} แต่ได้ ` +
          (items.length === 0
            ? "ไม่มีรายการ"
            : items
                .map(
                  (row) =>
                    `${row.name} @ ${formatBaht(row.unit_price)}`,
                )
                .join(", ")),
      );
      problems += 1;
    }
  }

  if (groupEntries.length > 0) {
    const order = orderBySender.get(groupSender);
    const messages = order
      ? (messagesByOrder.get(order.id) ?? [])
      : [];

    if (!order || messages.length !== groupEntries.length) {
      console.log(
        `✖ --group ควรได้ 1 ใบที่มี ${groupEntries.length} ข้อความ ` +
          `แต่ได้ ${order ? messages.length : 0}`,
      );
      problems += 1;
    }

    if (order) {
      const items = itemsByOrder.get(order.id) ?? [];

      for (const entry of groupEntries) {
        if (!entry.expected) continue;

        const found = items.some(
          (item) =>
            item.name === entry.expected.name &&
            item.unit_price === entry.expected.price,
        );

        if (!found) {
          console.log(
            `✖ --group ไม่พบ ${entry.expected.name} @ ` +
              `${formatBaht(entry.expected.price)}`,
          );
          problems += 1;
        }
      }
    }
  }

  if (problems === 0) {
    console.log("\n✔ ผลตรงกับที่คาด");
  }

  return problems;
}

async function cleanup(service, createdMenuIds = []) {
  console.log("\nลบข้อมูลทดสอบ...");

  const steps = [
    [
      "orders",
      () =>
        service
          .from("orders")
          .delete()
          .like("sender_line_user_id", `${SENDER_PREFIX}%`),
    ],
    [
      "webhook_events",
      () =>
        service
          .from("webhook_events")
          .delete()
          .like("webhook_event_id", `${EVENT_PREFIX}%`),
    ],
    [
      "messages",
      () =>
        service
          .from("messages")
          .delete()
          .like("sender_line_user_id", `${SENDER_PREFIX}%`),
    ],
    [
      "menus",
      () =>
        service
          .from("menus")
          .delete()
          .like("name", `${TEST_PREFIX}%`),
    ],
  ];

  for (const [label, run] of steps) {
    const { error } = await run();
    if (error) {
      console.error(`  ✖ ลบ ${label} ไม่สำเร็จ: ${error.message}`);
    } else {
      console.log(`  ✓ ${label}`);
    }
  }

  if (createdMenuIds.length > 0) {
    const { error } = await service
      .from("menus")
      .delete()
      .in("id", createdMenuIds);

    if (error) {
      console.error(`  ✖ ลบเมนูที่สร้างรอบนี้ไม่สำเร็จ: ${error.message}`);
    } else {
      console.log(`  ✓ เมนูที่สร้างรอบนี้ ${createdMenuIds.length} รายการ`);
    }
  }
}

async function main() {
  const options = parseArgs(process.argv.slice(2));

  if (options.help) {
    printHelp();
    return;
  }

  const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const serviceRoleKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
  const channelSecret = process.env.LINE_CHANNEL_SECRET;

  const missing = [
    ["NEXT_PUBLIC_SUPABASE_URL", supabaseUrl],
    ["SUPABASE_SERVICE_ROLE_KEY", serviceRoleKey],
  ]
    .filter(([, value]) => !value)
    .map(([name]) => name);

  if (missing.length > 0) {
    fail(
      `ไม่พบ env: ${missing.join(", ")}\n` +
        `รันด้วย npm run dev:line-sim (จะโหลด .env และ .env.local ให้)`,
    );
  }

  if (!options.cleanupOnly && !channelSecret) {
    fail(
      "ไม่พบ LINE_CHANNEL_SECRET\n" +
        "ค่านี้ต้องเป็น secret ของ LINE channel เดียวกับที่ dev server ใช้",
    );
  }

  assertLocalUrl(supabaseUrl, options.allowRemote, "Supabase");
  assertLocalUrl(options.url, options.allowRemote, "dev server");

  const service = createClient(supabaseUrl, serviceRoleKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  });

  if (options.cleanupOnly) {
    await cleanup(service);
    return;
  }

  const seed = options.seed ? parseSeed(options.seed) : DEFAULT_MENUS;
  const cases =
    options.texts.length > 0
      ? options.texts.map((text) => ({ text, expected: null }))
      : seed.map((menu) => ({
          text: `${menu.name} 1 แก้ว`,
          expected: { name: menu.name, price: menu.basePrice },
        }));

  if (options.group && cases.length < 2) {
    fail("--group ต้องมีอย่างน้อย 2 ข้อความ (หรือ seed 2 เมนู)");
  }

  const { createdMenuIds } = await ensureMenus(service, seed);
  const runId = `${Date.now().toString(36)}-${randomUUID().slice(0, 8)}`;
  const baseTimestamp = Date.now();

  const scenario = cases.map((item, index) => {
    const userId = `${SENDER_PREFIX}${runId}-${index}`;
    return {
      userId,
      expected: item.expected,
      event: textEvent({
        eventId: `${EVENT_PREFIX}${runId}-${index}-${randomUUID()}`,
        userId,
        text: item.text,
        timestamp: baseTimestamp + index * 1000,
      }),
    };
  });

  const groupSender = `${SENDER_PREFIX}${runId}-group`;
  const groupEntries = options.group
    ? cases.slice(0, 2).map((item, index) => ({
        userId: groupSender,
        expected: item.expected,
        event: textEvent({
          eventId: `${EVENT_PREFIX}${runId}-group-${index}-${randomUUID()}`,
          userId: groupSender,
          text: item.text,
          timestamp: baseTimestamp + 60_000 + index * 2000,
        }),
      }))
    : [];

  const entries = [...scenario, ...groupEntries];
  const events = entries.map((entry) => entry.event);

  console.log(
    `\nส่ง ${events.length} ข้อความไป ${options.url}/api/line/webhook`,
  );

  const summary = await postWebhook({
    targetUrl: options.url,
    channelSecret,
    events,
  });

  console.log(
    `webhook: received=${summary.received} recorded=${summary.recorded} ` +
      `duplicate=${summary.duplicate} ignored=${summary.ignored}`,
  );

  if (summary.recorded !== events.length) {
    console.log(
      `✖ คาดว่าจะบันทึก ${events.length} แต่บันทึก ${summary.recorded}`,
    );
  }

  const userIds = [...new Set(entries.map((entry) => entry.userId))];
  const results = await loadResults(service, userIds);
  printResults(results);

  const problems = verifyResults(
    results,
    scenario,
    groupEntries,
    groupSender,
  );

  if (options.cleanup) {
    await cleanup(service, createdMenuIds);
  } else {
    console.log(
      "\nเก็บข้อมูลไว้ดูบนกระดานได้ — ลบภายหลังด้วย " +
        "`npm run dev:line-sim -- --cleanup-only`",
    );
  }

  if (problems > 0 || summary.recorded !== events.length) {
    process.exitCode = 1;
  }
}

main().catch((error) => {
  fail(error instanceof Error ? error.message : String(error));
});
