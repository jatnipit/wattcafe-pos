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
 * ข้อความ 5 วินาที, และกระดานออเดอร์ โดยไม่ต้องแตะ LINE console
 *
 * ใช้:
 *   npm run dev:line-sim
 *   npm run dev:line-sim -- --link staff@example.com
 *   npm run dev:line-sim -- --as staff@example.com --text "โกโก้ปั่น 2 แก้ว"
 *   npm run dev:line-sim -- --postback "action=deliver&orderId=...&version=1"
 *   npm run dev:line-sim -- --burst
 *   npm run dev:line-sim -- --cleanup
 *
 * ตั้งแต่ ticket 06 ระบบรับเฉพาะข้อความจาก LINE ที่ผูกกับบัญชี Staff แล้ว
 * จึงต้องระบุ --link (ผูกให้อัตโนมัติผ่านคำสั่ง ผูก) หรือ --as (ใช้บัญชีที่ผูกอยู่)
 */

import { createHmac, randomInt, randomUUID } from "node:crypto";

import { createClient } from "@supabase/supabase-js";

const DEFAULT_TARGET_URL = "http://localhost:3000";
const TEST_PREFIX = "ทดสอบ";
const SENDER_PREFIX = "Udev-";
const EVENT_PREFIX = "dev-";
/** ระยะห่างของข้อความในโหมด --burst (ยังอยู่ในหน้าต่างรวม 5 วินาที) */
const BURST_DEFAULT_COUNT = 3;
const BURST_GAP_MS = 1500;
/** (n - 1) * 1.5s ต้องไม่เกินหน้าต่าง 5 วินาที จึงรับได้สูงสุด 4 ข้อความ */
const BURST_MAX_COUNT = Math.floor(5_000 / BURST_GAP_MS) + 1;
/** หน้าต่าง intake 5s + เผื่อ finalize/reply; รอสูงสุดเท่านี้ก่อนสรุปผล */
const AUTO_REPLY_TIMEOUT_MS = 12_000;
const AUTO_REPLY_POLL_MS = 500;
/** ต้องตรงกับ HASH_DOMAIN ใน src/line/link.ts */
const LINK_HASH_DOMAIN = "watt-cafe-line-link:v1:";
/** ต้องตรงกับ RECEIVED_ORDERS_COMMAND ใน src/line/received-orders.ts */
const RECEIVED_ORDERS_COMMAND = "รายการออเดอร์";
/** ต้องตรงกับ DELIVERING_ORDERS_COMMAND ใน src/line/received-orders.ts */
const DELIVERING_ORDERS_COMMAND = "รายการกำลังส่ง";
const LINK_COMMAND_PATTERN = /^ผูก\s+(\d{6})$/u;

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
    burst: 0,
    postbacks: [],
    as: null,
    link: null,
    stubUrl: null,
    assertNoPush: false,
    showPayload: false,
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
      case "--as":
        options.as = argv[index + 1] ?? "";
        index += 1;
        if (!options.as) fail("--as ต้องมีอีเมลบัญชี Staff");
        break;
      case "--link":
        options.link = argv[index + 1] ?? "";
        index += 1;
        if (!options.link) fail("--link ต้องมีอีเมลบัญชี Staff");
        break;
      case "--postback":
        options.postbacks.push(argv[index + 1] ?? "");
        index += 1;
        if (!options.postbacks.at(-1)) fail("--postback ต้องมี data");
        break;
      case "--burst": {
        const next = argv[index + 1];
        if (next && /^\d+$/.test(next)) {
          options.burst = Number(next);
          index += 1;
        } else {
          options.burst = BURST_DEFAULT_COUNT;
        }
        if (options.burst < 1) fail("--burst ต้องมีอย่างน้อย 1 ข้อความ");
        if (options.burst > BURST_MAX_COUNT) {
          fail(
            `--burst รับได้สูงสุด ${BURST_MAX_COUNT} ข้อความ ` +
              `(ห่างกัน ${BURST_GAP_MS / 1000} วินาที ต้องอยู่ในหน้าต่าง 5 วินาที)`,
          );
        }
        break;
      }
      case "--stub-url":
        options.stubUrl = argv[index + 1] ?? "";
        index += 1;
        if (!options.stubUrl) fail("--stub-url ต้องมี URL");
        break;
      case "--assert-no-push":
        options.assertNoPush = true;
        break;
      case "--show-payload":
        options.showPayload = true;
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

  if (options.as && options.link) {
    fail("ใช้ --as หรือ --link อย่างใดอย่างหนึ่ง");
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

function textEvent({ eventId, userId, text, timestamp, replyToken }) {
  return {
    type: "message",
    webhookEventId: eventId,
    timestamp,
    ...(replyToken ? { replyToken } : {}),
    source: { type: "user", userId },
    message: { type: "text", id: `msg-${eventId}`, text },
  };
}

function postbackEvent({ eventId, userId, data, timestamp, replyToken }) {
  return {
    type: "postback",
    webhookEventId: eventId,
    timestamp,
    ...(replyToken ? { replyToken } : {}),
    source: { type: "user", userId },
    postback: { data },
  };
}

function printHelp() {
  console.log(`
จำลอง LINE webhook เข้า dev server

  npm run dev:line-sim [ตัวเลือก]

ต้องระบุผู้ส่งอย่างน้อยหนึ่งอย่าง:
  --link <email>          ผูกบัญชี Staff ให้ตัวจำลองผ่านคำสั่ง ผูก จริง (ถ้าผูกแล้วใช้ต่อ)
  --as <email>            ใช้ LINE userId ที่บัญชีนั้นผูกไว้แล้ว

ตัวเลือก:
  --seed "ชื่อ:ราคา,..."  เมนูที่ต้องการให้มีก่อนส่ง (ราคาเป็นสตางค์)
                          ค่าเริ่มต้น: ${DEFAULT_MENUS.map((menu) => menu.name).join(", ")}
  --text "ข้อความ"        ส่งข้อความนี้แทนชุดเริ่มต้น (ใส่ซ้ำได้)
  --group                 เพิ่มเคสส่งสองข้อความห่างกัน 2 วินาที ต้องได้ใบเดียว
  --burst [จำนวน]         ส่งข้อความแยก request ห่างกัน ${BURST_GAP_MS / 1000} วินาที
                          ในหน้าต่าง 5 วินาที (ค่าเริ่มต้น ${BURST_DEFAULT_COUNT}, สูงสุด ${BURST_MAX_COUNT})
                          เมื่อใช้กับ stub จะรอ ~5 วินาทีเพื่อยืนยันว่าบอทตอบครั้งเดียว
  --postback "<data>"     ส่ง postback พร้อม data (ใส่ซ้ำได้)
  --url <url>             ปลายทางของ dev server (ค่าเริ่มต้น ${DEFAULT_TARGET_URL})
  --stub-url <url>        ตรวจข้อความขาออกที่ LINE API stub (ค่าเริ่มต้นอ่าน LINE_API_BASE_URL)
  --assert-no-push        บังคับว่าต้องตรวจกับ stub และห้ามมี push/multicast/broadcast
  --show-payload          พิมพ์ body ที่บอทส่งออกให้ดูเต็ม ๆ
  --cleanup               ลบข้อมูลทดสอบและปลดลิงก์ Udev- หลังจบ
  --cleanup-only          ลบข้อมูลทดสอบแล้วจบ ไม่ส่งข้อความ
  --allow-remote          อนุญาต Supabase/dev server ที่ไม่ใช่ local (ระวัง!)
  -h, --help              แสดงข้อความนี้

ตัวอย่าง:
  npm run dev:line-sim -- --link staff@example.com
  npm run dev:line-sim -- --as staff@example.com --text "โกโก้ปั่น 2 แก้ว"
  npm run dev:line-sim -- --as staff@example.com --text "รายการกำลังส่ง"
  npm run dev:line-sim -- --as staff@example.com --postback "action=list-delivering"
  npm run dev:line-sim -- --link staff@example.com --burst --assert-no-push
  npm run dev:line-sim -- --as staff@example.com --postback "action=deliver&orderId=<uuid>&version=<n>"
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
  const itemsByMessage = new Map();
  const messagesByOrder = new Map();
  const messagesByKey = new Map();

  if (orders.length === 0) {
    return {
      orders,
      itemsByOrder,
      itemsByMessage,
      messagesByOrder,
      messagesByKey,
    };
  }

  const orderIds = orders.map((order) => order.id);
  const [itemsResult, messagesResult] = await Promise.all([
    service
      .from("order_items")
      .select(
        "order_id, message_id, name, quantity, unit_price, line_total, options_snapshot",
      )
      .in("order_id", orderIds)
      .order("created_at", { ascending: true }),
    service
      .from("messages")
      .select("id, order_id, body, sent_at")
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
    const byOrder = itemsByOrder.get(item.order_id) ?? [];
    byOrder.push(item);
    itemsByOrder.set(item.order_id, byOrder);

    if (item.message_id) {
      const byMessage = itemsByMessage.get(item.message_id) ?? [];
      byMessage.push(item);
      itemsByMessage.set(item.message_id, byMessage);
    }
  }

  for (const message of messagesResult.data ?? []) {
    const byOrder = messagesByOrder.get(message.order_id) ?? [];
    byOrder.push(message);
    messagesByOrder.set(message.order_id, byOrder);

    messagesByKey.set(
      messageKey(message.body, Date.parse(message.sent_at)),
      message,
    );
  }

  return {
    orders,
    itemsByOrder,
    itemsByMessage,
    messagesByOrder,
    messagesByKey,
  };
}

/** คีย์เดียวกับที่ sim ใช้ตรวจว่าข้อความที่ส่งไปกลายเป็นแถวไหน */
function messageKey(body, timestamp) {
  return `${body}|${new Date(timestamp).toISOString()}`;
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

function entryMessage(results, entry) {
  return results.messagesByKey.get(
    messageKey(entry.event.message.text, entry.event.timestamp),
  );
}

/** ใบที่ข้อความของรอบนี้ต่อเข้า ใช้คาดจำนวน auto-reply */
function runOrderIds(results, entries) {
  const ids = new Set();

  for (const entry of entries) {
    const message = entryMessage(results, entry);
    if (message?.order_id) ids.add(message.order_id);
  }

  return ids;
}

/**
 * ใบที่ตอบลิสต์อัตโนมัติไปแล้วก่อนรอบนี้
 *
 * ถ้ารอบใหม่รวมข้อความเข้าใบเดิมที่ตอบไปแล้ว ระบบจะไม่ตอบซ้ำตามกติกา
 * จึงต้องไม่นับใบนั้นเป็น auto-reply ที่ต้องรอ
 */
async function repliedOrderIds(service, sender) {
  const { data, error } = await service
    .from("orders")
    .select("id")
    .eq("sender_line_user_id", sender)
    .not("intake_replied_at", "is", null);

  if (error) fail(`อ่านสถานะตอบอัตโนมัติไม่สำเร็จ: ${error.message}`);

  return new Set((data ?? []).map((row) => row.id));
}

/** รอจน stub เห็นคำขอ reply ครบตามที่คาด หรือหมดเวลา (loading ไม่นับ) */
async function waitForOutbound(stub, expectedReplies) {
  const deadline = Date.now() + AUTO_REPLY_TIMEOUT_MS;
  let summary = await stubRequest(stub, "/__stub/summary");

  while (summary.reply < expectedReplies && Date.now() < deadline) {
    await sleep(AUTO_REPLY_POLL_MS);
    summary = await stubRequest(stub, "/__stub/summary");
  }

  return summary;
}

/**
 * ตรวจว่ารายการที่ matcher จับได้ตรงกับ expected ของแต่ละข้อความ
 *
 * ใช้ message_id แยกรายการของแต่ละข้อความ แม้ข้อความหลายอันจะถูก
 * รวมอยู่ในออเดอร์เดียวกันก็ตาม
 */
function verifyMatches(results, entries, label) {
  let problems = 0;

  for (const entry of entries) {
    if (!entry.expected) continue;

    const message = entryMessage(results, entry);
    if (!message) {
      console.log(
        `✖ ${label} ไม่พบข้อความ "${entry.event.message.text}" ในฐานข้อมูล`,
      );
      problems += 1;
      continue;
    }

    const items = results.itemsByMessage.get(message.id) ?? [];
    const item = items[0];
    const matched =
      items.length === 1 &&
      item.name === entry.expected.name &&
      item.unit_price === entry.expected.price;

    if (!matched) {
      console.log(
        `✖ ${label} "${entry.event.message.text}" ควรได้ ${entry.expected.name} ` +
          `@ ${formatBaht(entry.expected.price)} แต่ได้ ` +
          (items.length === 0
            ? "ไม่มีรายการ"
            : items
                .map((row) => `${row.name} @ ${formatBaht(row.unit_price)}`)
                .join(", ")),
      );
      problems += 1;
    }
  }

  return problems;
}

/**
 * ตรวจว่าข้อความหลายข้อความถูกรวมเป็นออเดอร์เดียวจริง
 *
 * ใช้ทั้ง --group และ --burst (ต่างกันแค่ burst ส่งแยก request)
 */
function verifyGrouped(results, entries, label) {
  if (entries.length === 0) return 0;

  const messages = entries.map((entry) => entryMessage(results, entry));
  const missing = messages.filter((message) => !message).length;

  if (missing > 0) {
    console.log(
      `✖ ${label} ไม่พบข้อความ ${missing}/${entries.length} ในฐานข้อมูล`,
    );
    return 1;
  }

  const orderIds = new Set(messages.map((message) => message.order_id));

  if (orderIds.size !== 1) {
    console.log(`✖ ${label} ควรได้ 1 ใบ แต่ได้ ${orderIds.size} ใบ`);
    return 1;
  }

  let problems = 0;
  const orderId = [...orderIds][0];
  const stored = results.messagesByOrder.get(orderId) ?? [];

  if (stored.length !== entries.length) {
    console.log(
      `✖ ${label} ควรมี ${entries.length} ข้อความในใบเดียว แต่มี ${stored.length}`,
    );
    problems += 1;
  }

  return problems + verifyMatches(results, entries, label);
}

function verifyResults(results, { scenario, groupEntries, burstEntries }) {
  let problems = 0;

  problems += verifyMatches(results, scenario, "ข้อความ");
  problems += verifyGrouped(results, groupEntries, "--group");
  problems += verifyGrouped(results, burstEntries, "--burst");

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
    [
      "line_link_attempts",
      () =>
        service
          .from("line_link_attempts")
          .delete()
          .like("line_user_id", `${SENDER_PREFIX}%`),
    ],
    [
      "users (line link)",
      () =>
        service
          .from("users")
          .update({ line_user_id: null, line_linked_at: null })
          .like("line_user_id", `${SENDER_PREFIX}%`),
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

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function classifyText(text) {
  const trimmed = text.trim();
  if (
    trimmed === RECEIVED_ORDERS_COMMAND ||
    trimmed === DELIVERING_ORDERS_COMMAND
  ) {
    return "listed";
  }
  if (LINK_COMMAND_PATTERN.test(trimmed)) return "link";
  return "recorded";
}

function emptySummary() {
  return {
    received: 0,
    recorded: 0,
    duplicate: 0,
    ignored: 0,
    linked: 0,
    linkFailed: 0,
    listed: 0,
    postback: 0,
    actioned: 0,
    stale: 0,
  };
}

function mergeSummary(total, next) {
  for (const key of Object.keys(total)) {
    total[key] += next[key] ?? 0;
  }
}

function printSummary(summary, label) {
  console.log(
    `${label}: received=${summary.received} recorded=${summary.recorded} ` +
      `duplicate=${summary.duplicate} ignored=${summary.ignored} ` +
      `listed=${summary.listed} postback=${summary.postback} ` +
      `actioned=${summary.actioned} stale=${summary.stale}`,
  );
}

/**
 * LINE API base URL ที่จะตรวจข้อความขาออก
 *
 * ใช้ --stub-url ก่อน แล้วจึง LINE_API_BASE_URL และรับเฉพาะ local เท่านั้น
 * ถ้าตั้งเป็น URL อื่นจะข้ามการตรวจเพื่อไม่ยิงไปหาอะไรที่อยู่นอกเครื่อง
 */
function resolveStub(options) {
  const value = options.stubUrl ?? process.env.LINE_API_BASE_URL;
  if (!value) return null;

  let url;
  try {
    url = new URL(value);
  } catch {
    fail(`LINE API base URL ไม่ถูกต้อง: ${value}`);
  }

  if (!isLocalHost(url.hostname)) {
    console.log(
      `ข้ามการตรวจขาออก: ${value} ไม่ใช่ LINE stub บนเครื่อง (${url.hostname})`,
    );
    return null;
  }

  return value.replace(/\/+$/, "");
}

async function stubRequest(base, path, { method = "GET", body } = {}) {
  let response;

  try {
    response = await fetch(`${base}${path}`, {
      method,
      ...(body
        ? {
            headers: { "content-type": "application/json" },
            body: JSON.stringify(body),
          }
        : {}),
    });
  } catch (error) {
    fail(
      `เชื่อมต่อ LINE stub ที่ ${base} ไม่ได้: ` +
        `${error instanceof Error ? error.message : String(error)}\n` +
        "เปิดอีก terminal แล้วรัน npm run dev:line-stub",
    );
  }

  if (!response.ok) {
    fail(`LINE stub ตอบ ${response.status} ที่ ${path}`);
  }

  return response.json();
}

/**
 * อ่านสิ่งที่บอทส่งออกจาก stub และยืนยันว่าไม่มีการเรียก push
 *
 * ค่าเริ่มต้นตรวจทุกครั้งที่ตั้ง stub ไว้ ส่วน --assert-no-push บังคับว่า
 * ต้องมี stub ให้ตรวจ (ใช้เป็น gate ของ ticket 08)
 */
async function reportOutbound({
  stub,
  options,
  expectedReplies,
  verifyOutbound,
  autoReplies,
  burstReplyPrefix,
  expectBurstReply,
}) {
  if (!stub) {
    if (options.assertNoPush) {
      fail(
        "--assert-no-push ต้องมี LINE_API_BASE_URL ที่ชี้ไป stub บนเครื่อง\n" +
          "ตั้ง LINE_API_BASE_URL=http://127.0.0.1:3100 ใน .env.local แล้ว restart dev server",
      );
    }

    console.log(
      "\nไม่ได้ตั้ง LINE_API_BASE_URL ที่เป็น local — ข้ามการตรวจข้อความขาออก",
    );
    return 0;
  }

  const summary = await stubRequest(stub, "/__stub/summary");

  console.log(
    `\nขาออกที่ stub: reply=${summary.reply} loading=${summary.loading} ` +
      `push=${summary.push} ` +
      `multicast=${summary.multicast} broadcast=${summary.broadcast} ` +
      `reply token ซ้ำ=${summary.reusedReplyTokens}`,
  );
  console.log(`ตอบลิสต์อัตโนมัติที่คาด: ${autoReplies} ใบ`);

  if (options.showPayload) {
    const { requests } = await stubRequest(stub, "/__stub/requests");

    for (const request of requests) {
      console.log(
        `\n  ${request.kind} ${request.path} (${request.bytes} bytes)`,
      );
      console.log(JSON.stringify(request.body, null, 2));
    }
  }

  let problems = 0;

  if (
    verifyOutbound
      ? summary.reply !== expectedReplies
      : expectedReplies > 0 && summary.reply === 0
  ) {
    console.log(
      verifyOutbound
        ? `✖ คาด reply ${expectedReplies} ครั้ง แต่ stub ได้ ${summary.reply} ครั้ง` +
          (summary.reply === 0
            ? " — ไม่มีคำขอมาถึง stub เลย ตรวจว่า dev server ตั้ง LINE_API_BASE_URL แล้ว restart"
            : "")
        : "✖ มีคำสั่งที่ต้องตอบแต่ไม่มีคำขอมาถึง stub — " +
          "ตรวจว่า dev server ตั้ง LINE_API_BASE_URL แล้ว restart",
    );
    problems += 1;
  }

  // burst ต้องรวมเป็นใบเดียวและตอบครั้งเดียว: token ของ burst ถูกใช้ได้ตัวเดียว
  if (expectBurstReply) {
    const { requests } = await stubRequest(stub, "/__stub/requests");
    const used = requests.filter(
      (request) =>
        request.kind === "reply" &&
        typeof request.replyToken === "string" &&
        request.replyToken.startsWith(burstReplyPrefix),
    );

    if (used.length !== 1) {
      console.log(
        `✖ burst ต้องตอบครั้งเดียว แต่พบ reply token ของ burst ถูกใช้ ${used.length} ตัว`,
      );
      problems += 1;
    } else {
      console.log("✔ burst รวมเป็นใบเดียวและตอบลิสต์ครั้งเดียว");
    }
  }

  if (
    summary.push +
      summary.multicast +
      summary.broadcast +
      summary.narrowcast >
    0
  ) {
    console.log(
      "✖ พบ push/multicast/broadcast ซึ่งระบบนี้ห้ามใช้ (ADR-0009)",
    );
    problems += 1;
  }

  if (summary.reusedReplyTokens > 0) {
    console.log(
      `✖ มี reply token ที่ถูกใช้ซ้ำ ${summary.reusedReplyTokens} ตัว (token ใช้ได้ครั้งเดียว)`,
    );
    problems += 1;
  }

  if (options.assertNoPush && problems === 0) {
    console.log(
      "✔ ไม่มีการเรียก push/multicast/broadcast และไม่ใช้ reply token ซ้ำ",
    );
  }

  return problems;
}

async function findUser(service, email) {
  const normalized = email.trim().toLowerCase();
  const { data, error } = await service
    .from("users")
    .select("id, email, display_name, status, line_user_id")
    .ilike("email", normalized)
    .maybeSingle();

  if (error) fail(`อ่าน users ไม่สำเร็จ: ${error.message}`);
  if (!data) {
    fail(
      `ไม่พบบัญชี ${email} ใน Supabase local\n` +
        "สร้างบัญชี dev ด้วย npm run db:seed:dev-users หรือระบุอีเมลที่มีอยู่",
    );
  }
  if (data.status !== "active") {
    fail(`บัญชี ${email} ไม่ active (${data.status})`);
  }

  return data;
}

/**
 * หา LINE userId ที่ผูกกับ Staff แล้ว
 *
 * --as ใช้การผูกเดิมเท่านั้น ส่วน --link จะออกรหัสแล้วส่งคำสั่ง ผูก <รหัส>
 * ผ่าน webhook จริงเมื่อบัญชียังไม่ผูก จึงได้ผลเหมือนผู้ใช้ผูกเองบน LINE
 */
async function resolveSender(
  service,
  options,
  { channelSecret, targetUrl, runId },
) {
  const email = options.link ?? options.as;

  if (!email) {
    fail(
      "ต้องระบุ --link <email> หรือ --as <email>\n" +
        "ตั้งแต่ ticket 06 ระบบรับเฉพาะข้อความจาก LINE ที่ผูกกับ Staff แล้ว\n" +
        "ครั้งแรกใช้ --link <อีเมลบัญชี dev> เพื่อให้ตัวจำลองผูกบัญชีให้",
    );
  }

  const user = await findUser(service, email);

  if (options.as) {
    if (!user.line_user_id) {
      fail(`บัญชี ${email} ยังไม่ผูก LINE — ใช้ --link ${email} แทน`);
    }
    console.log(`ใช้ LINE userId ที่ผูกอยู่แล้วของ ${email}`);
    return { sender: user.line_user_id, linkedNow: false };
  }

  if (user.line_user_id) {
    console.log(`บัญชี ${email} ผูก LINE อยู่แล้ว ใช้การผูกเดิม`);
    return { sender: user.line_user_id, linkedNow: false };
  }

  const pepper = process.env.LINE_LINK_CODE_PEPPER;
  if (!pepper) {
    fail(
      "ไม่พบ LINE_LINK_CODE_PEPPER\n" +
        "ตั้งค่าใน .env.local ให้ตรงกับ dev server แล้วรันใหม่",
    );
  }

  const code = String(randomInt(0, 1_000_000)).padStart(6, "0");
  const codeHash = createHmac("sha256", pepper)
    .update(`${LINK_HASH_DOMAIN}${code}`, "utf8")
    .digest("hex");

  const { data, error } = await service.rpc("issue_line_link_code", {
    p_user_id: user.id,
    p_code_hash: codeHash,
  });

  if (error) fail(`ออกรหัสผูกไม่สำเร็จ: ${error.message}`);
  if (!data || data.outcome !== "ok") {
    fail(`ออกรหัสผูกไม่สำเร็จ: ${data?.outcome ?? "ไม่ทราบสาเหตุ"}`);
  }

  const sender = `${SENDER_PREFIX}${runId}-staff`;
  const summary = await postWebhook({
    targetUrl,
    channelSecret,
    events: [
      textEvent({
        eventId: `${EVENT_PREFIX}${runId}-link`,
        userId: sender,
        text: `ผูก ${code}`,
        timestamp: Date.now(),
        replyToken: `rt-dev-${runId}-link`,
      }),
    ],
  });

  if (summary.linked !== 1) {
    fail(
      `ผูกบัญชีไม่สำเร็จ (linked=${summary.linked ?? 0})\n` +
        "ตรวจว่า LINE_LINK_CODE_PEPPER ใน .env.local ตรงกับ dev server",
    );
  }

  const { data: linked, error: checkError } = await service
    .from("users")
    .select("line_user_id")
    .eq("id", user.id)
    .single();

  if (checkError) fail(`ตรวจการผูกไม่สำเร็จ: ${checkError.message}`);
  if (linked.line_user_id !== sender) {
    fail("ผูกบัญชีแล้วแต่ line_user_id ไม่ตรงกับ sender ของตัวจำลอง");
  }

  console.log(`ผูกบัญชี ${email} กับ ${sender} แล้ว`);
  return { sender, linkedNow: true };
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

  const stub = resolveStub(options);
  if (stub) {
    await stubRequest(stub, "/__stub/reset", { method: "POST" });
  }

  const runId = `${Date.now().toString(36)}-${randomUUID().slice(0, 8)}`;
  const { sender, linkedNow } = await resolveSender(service, options, {
    channelSecret,
    targetUrl: options.url,
    runId,
  });

  // ใบที่ตอบอัตโนมัติไปแล้วก่อนรอบนี้ ระบบจะไม่ตอบซ้ำแม้มีข้อความใหม่มาต่อ
  const repliedBeforeRun = stub
    ? await repliedOrderIds(service, sender)
    : new Set();

  const seed = options.seed ? parseSeed(options.seed) : DEFAULT_MENUS;
  const cases =
    options.texts.length > 0
      ? options.texts.map((text) => ({ text, expected: null }))
      : seed.map((menu) => ({
          text: `${menu.name} 1 แก้ว`,
          expected: { name: menu.name, price: menu.basePrice },
        }));

  // การผูกบัญชีต้องผ่าน --link เพื่อให้ตรวจผลการผูกได้จริง
  const linkCase = cases.find((item) => classifyText(item.text) === "link");
  if (linkCase) {
    fail(
      `ส่งคำสั่ง "ผูก <รหัส>" ผ่าน --text ไม่ได้ — ใช้ --link <email> แทน`,
    );
  }

  // คำสั่งไม่สร้างข้อความ จึงใช้เป็นเคสของ --group/--burst ไม่ได้
  const groupedCases = cases.filter(
    (item) => classifyText(item.text) === "recorded",
  );

  if (options.group && groupedCases.length < 2) {
    fail("--group ต้องมีอย่างน้อย 2 ข้อความที่ไม่ใช่คำสั่ง");
  }
  if (options.burst > 0 && groupedCases.length === 0) {
    fail("--burst ต้องมีข้อความที่ไม่ใช่คำสั่งอย่างน้อย 1 ข้อความ");
  }

  const { createdMenuIds } = await ensureMenus(service, seed);
  const baseTimestamp = Date.now();

  const scenario = cases.map((item, index) => ({
    expected: item.expected,
    event: textEvent({
      eventId: `${EVENT_PREFIX}${runId}-${index}-${randomUUID()}`,
      userId: sender,
      text: item.text,
      timestamp: baseTimestamp + index * 1000,
      replyToken: `rt-dev-${runId}-${index}`,
    }),
  }));

  const groupEntries = options.group
    ? groupedCases.slice(0, 2).map((item, index) => ({
        expected: item.expected,
        event: textEvent({
          eventId: `${EVENT_PREFIX}${runId}-group-${index}-${randomUUID()}`,
          userId: sender,
          text: item.text,
          timestamp: baseTimestamp + 60_000 + index * 2000,
          replyToken: `rt-dev-${runId}-group-${index}`,
        }),
      }))
    : [];

  const burstEntries =
    options.burst > 0
      ? Array.from({ length: options.burst }, (_, index) => {
          const item = groupedCases[index % groupedCases.length];

          return {
            expected: item.expected,
            event: textEvent({
              eventId: `${EVENT_PREFIX}${runId}-burst-${index}-${randomUUID()}`,
              userId: sender,
              text: item.text,
              timestamp: baseTimestamp + 120_000 + index * BURST_GAP_MS,
              replyToken: `rt-dev-${runId}-burst-${index}`,
            }),
          };
        })
      : [];

  const postbacks = options.postbacks.map((data, index) =>
    postbackEvent({
      eventId: `${EVENT_PREFIX}${runId}-postback-${index}`,
      userId: sender,
      data,
      timestamp: baseTimestamp + 180_000 + index * 1000,
      replyToken: `rt-dev-${runId}-postback-${index}`,
    }),
  );

  const summary = emptySummary();
  const mainEntries = [...scenario, ...groupEntries];

  if (mainEntries.length > 0) {
    console.log(
      `\nส่ง ${mainEntries.length} ข้อความไป ${options.url}/api/line/webhook`,
    );

    const mainSummary = await postWebhook({
      targetUrl: options.url,
      channelSecret,
      events: mainEntries.map((entry) => entry.event),
    });

    printSummary(mainSummary, "webhook");
    mergeSummary(summary, mainSummary);
  }

  // burst ส่งแยก request เหมือน LINE ส่งข้อความติดกันจริง
  for (const [index, entry] of burstEntries.entries()) {
    if (index > 0) await sleep(BURST_GAP_MS);

    const burstSummary = await postWebhook({
      targetUrl: options.url,
      channelSecret,
      events: [entry.event],
    });

    printSummary(burstSummary, `burst ${index + 1}/${burstEntries.length}`);
    mergeSummary(summary, burstSummary);
  }

  if (postbacks.length > 0) {
    const postbackSummary = await postWebhook({
      targetUrl: options.url,
      channelSecret,
      events: postbacks,
    });

    printSummary(postbackSummary, "postback");
    mergeSummary(summary, postbackSummary);
  }

  const expected = {
    recorded: 0,
    listed: 0,
    ignored: 0,
    postback: postbacks.length,
  };

  const runEntries = [...scenario, ...groupEntries, ...burstEntries];

  for (const entry of runEntries) {
    const kind = classifyText(entry.event.message.text);
    if (kind === "listed") expected.listed += 1;
    else expected.recorded += 1;
  }

  let problems = 0;

  for (const key of Object.keys(expected)) {
    if (summary[key] !== expected[key]) {
      console.log(`✖ ${key}: คาด ${expected[key]} แต่ได้ ${summary[key]}`);
      problems += 1;
    }
  }

  // ทุก postback จากผู้ผูกได้ reply กลับ (ลิสต์/ยืนยัน/แจ้งการ์ดเก่า) ในคำขอเดิม
  const baseReplies =
    expected.listed + (linkedNow ? 1 : 0) + postbacks.length;
  let autoReplies = 0;
  let verifyOutbound = false;
  let expectBurstReply = false;

  // ticket 08 AC: เห็นว่าบอทตอบครั้งเดียวหลัง burst — รอ after() ของ dev server
  // ให้ปิดหน้าต่างและตอบก่อนสรุปผล (ช้าลง ~5 วินาทีเฉพาะเมื่อใช้ --burst + stub)
  if (stub && burstEntries.length > 0) {
    const interim = await loadResults(service, [sender]);
    const targets = [...runOrderIds(interim, runEntries)].filter(
      (orderId) => !repliedBeforeRun.has(orderId),
    );

    autoReplies = targets.length;
    verifyOutbound = true;

    const burstOrderIds = [...runOrderIds(interim, burstEntries)];
    expectBurstReply = burstOrderIds.some(
      (orderId) => !repliedBeforeRun.has(orderId),
    );

    if (targets.length > 0) {
      console.log(`\nรอ auto-reply ~5 วินาที (คาด ${targets.length} ใบ)...`);
      await waitForOutbound(stub, baseReplies + autoReplies);
    }
  }

  const results = await loadResults(service, [sender]);
  printResults(results);

  problems += verifyResults(results, {
    scenario,
    groupEntries,
    burstEntries,
  });

  problems += await reportOutbound({
    stub,
    options,
    expectedReplies: baseReplies + autoReplies,
    verifyOutbound,
    autoReplies,
    burstReplyPrefix: `rt-dev-${runId}-burst-`,
    expectBurstReply,
  });

  if (options.cleanup) {
    await cleanup(service, createdMenuIds);
  } else {
    console.log(
      "\nเก็บข้อมูลไว้ดูบนกระดานได้ — ลบภายหลังด้วย " +
        "`npm run dev:line-sim -- --cleanup-only`",
    );
  }

  if (problems > 0) {
    process.exitCode = 1;
  }
}

main().catch((error) => {
  fail(error instanceof Error ? error.message : String(error));
});
