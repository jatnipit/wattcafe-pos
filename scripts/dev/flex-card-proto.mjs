#!/usr/bin/env node
/**
 * Prototype: การ์ดออเดอร์แบบใหม่ใน LINE (throwaway)
 *
 * ตอบคำถามเดียว: การ์ดแบบที่ตกลงกันไว้ (mega + ข้อความลูกค้าเต็ม + เวลารับ)
 * ยังอยู่ในเพดานของ LINE ไหม และประกอบเสร็จเร็วพอหรือไม่
 *
 *   node scripts/dev/flex-card-proto.mjs
 *
 * ผลลัพธ์:
 *   - ขนาด payload ของแต่ละกรณี (เพดานที่ตั้งไว้ 50,000 byte)
 *   - เวลาประกอบ Flex (เฉพาะการประกอบ ไม่รวม query ฐานข้อมูล)
 *   - ไฟล์ JSON สำหรับวางใน Flex Message Simulator
 *     https://developers.line.biz/flex-simulator/
 *
 * ไฟล์นี้ไม่ถูก import จากที่ไหน และจะถูกลบทิ้งหลังคำตอบถูกย้ายเข้า
 * src/line/received-orders.ts พร้อมเทสต์
 */

import { mkdir, writeFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const HERE = dirname(fileURLToPath(import.meta.url));
const OUT_DIR = join(HERE, "..", "..", ".scratch", "flex-card-prototype");

const MAX_PAYLOAD_BYTES = 50_000;
/** 5 บับเบิลรวม: ออเดอร์ไม่เกิน 5 ใบแสดงครบ เกินนั้นเหลือ 4 ใบ + บับเบิลสรุป */
const MAX_BUBBLES = 5;
const MAX_MESSAGE_CHARS = 150;
const MAX_MESSAGE_LINES = 4;
const MAX_ALT_TEXT_LENGTH = 1_500;

const moneyFormat = new Intl.NumberFormat("th-TH", {
  style: "currency",
  currency: "THB",
  minimumFractionDigits: 0,
  maximumFractionDigits: 2,
});

const timeFormat = new Intl.DateTimeFormat("th-TH", {
  timeZone: "Asia/Bangkok",
  hour: "2-digit",
  minute: "2-digit",
});

const dateFormat = new Intl.DateTimeFormat("th-TH", {
  timeZone: "Asia/Bangkok",
  day: "numeric",
  month: "short",
  year: "numeric",
});

function formatMoney(satang) {
  return moneyFormat.format(satang / 100);
}

function formatClock(iso) {
  return timeFormat.format(new Date(iso));
}

function formatDate(iso) {
  return dateFormat.format(new Date(iso));
}

/** ตัดตาม grapheme เหมือน production (slice ตรง ๆ จะตัดกลางอีโมจิ/สระไทย) */
const graphemeSegmenter = new Intl.Segmenter("th", { granularity: "grapheme" });

/** ตัดข้อความฝั่งเซิร์ฟเวอร์ เพื่อกันเพดาน payload (maxLines ตัดแค่ตอนแสดง) */
function truncate(value, max) {
  const trimmed = value.trim();
  const graphemes = Array.from(
    graphemeSegmenter.segment(trimmed),
    (segment) => segment.segment,
  );
  if (graphemes.length <= max) return trimmed;
  return `${graphemes.slice(0, max - 1).join("")}…`;
}

function receivedAtLine(order) {
  return {
    type: "text",
    text: `รับ ${formatClock(order.createdAt)} น. · ${formatDate(order.createdAt)}`,
    size: "xs",
    color: "#6B7280",
  };
}

function badges(order) {
  const list = [];
  if (order.unmatched) {
    list.push({
      type: "text",
      text: "จับเมนูไม่ได้",
      size: "xs",
      weight: "bold",
      color: "#B45309",
    });
  }
  return list;
}

function messageBlock(order) {
  if (order.messages.length === 0) {
    return [
      {
        type: "text",
        text: "ไม่มีข้อความจากลูกค้า",
        size: "md",
        color: "#6B7280",
        wrap: true,
      },
    ];
  }

  const joined = order.messages.map((message) => message.body).join("\n");

  return [
    {
      type: "text",
      text: truncate(joined, MAX_MESSAGE_CHARS),
      size: "lg",
      wrap: true,
      maxLines: MAX_MESSAGE_LINES,
    },
  ];
}

function totalRow(order) {
  return {
    type: "box",
    layout: "horizontal",
    margin: "md",
    contents: [
      {
        type: "text",
        text:
          order.items.length === 0
            ? "ยังไม่มีรายการที่จับได้"
            : `${order.items.length} รายการ`,
        size: "sm",
        color: "#6B7280",
        flex: 0,
      },
      {
        type: "text",
        text: formatMoney(order.total),
        size: "md",
        weight: "bold",
        align: "end",
      },
    ],
  };
}

function transitionButton(order, action, label) {
  return {
    type: "button",
    style: "primary",
    height: "sm",
    action: {
      type: "postback",
      label,
      data: `action=${action}&orderId=${order.id}&version=${order.version}`,
    },
  };
}

function orderFooter(order, baseUrl, status) {
  const contents =
    status === "received"
      ? [
          transitionButton(order, "deliver", "พร้อมส่ง"),
          {
            type: "button",
            style: "secondary",
            height: "sm",
            action: {
              type: "uri",
              label: "แก้ไขออเดอร์",
              uri: `${baseUrl}/orders/${order.id}?openExternalBrowser=1`,
            },
          },
        ]
      : [transitionButton(order, "delivered", "ส่งสำเร็จ")];

  return { type: "box", layout: "vertical", spacing: "sm", contents };
}

function orderBubble(order, baseUrl, status) {
  return {
    type: "bubble",
    size: "mega",
    header: {
      type: "box",
      layout: "vertical",
      spacing: "sm",
      contents: [
        {
          type: "text",
          text: order.orderNumber,
          size: "md",
          weight: "bold",
          wrap: true,
        },
        ...badges(order),
        receivedAtLine(order),
      ],
    },
    body: {
      type: "box",
      layout: "vertical",
      spacing: "md",
      contents: [...messageBlock(order), totalRow(order)],
    },
    footer: orderFooter(order, baseUrl, status),
  };
}

function boardFooter(baseUrl, status) {
  return {
    type: "box",
    layout: "vertical",
    contents: [
      {
        type: "button",
        style: "secondary",
        height: "sm",
        action: {
          type: "uri",
          label: "เปิดกระดาน",
          uri: `${baseUrl}/?tab=${status}&openExternalBrowser=1`,
        },
      },
    ],
  };
}

function emptyBubble(baseUrl, status) {
  return {
    type: "bubble",
    size: "mega",
    body: {
      type: "box",
      layout: "vertical",
      spacing: "md",
      contents: [
        {
          type: "text",
          text:
            status === "received"
              ? "ยังไม่มีออเดอร์ที่ต้องทำ"
              : "ไม่มีออเดอร์ที่กำลังส่ง",
          size: "md",
          weight: "bold",
          wrap: true,
        },
        {
          type: "text",
          text:
            status === "received"
              ? "ออเดอร์ใหม่จะขึ้นที่นี่เมื่อมีข้อความสั่งซื้อเข้ามา"
              : "กดพร้อมส่งบนการ์ดออเดอร์ใหม่ แล้วใบจะมาอยู่ที่นี่",
          size: "sm",
          color: "#6B7280",
          wrap: true,
        },
      ],
    },
    footer: boardFooter(baseUrl, status),
  };
}

function moreBubble(remaining, baseUrl, status) {
  return {
    type: "bubble",
    size: "mega",
    body: {
      type: "box",
      layout: "vertical",
      spacing: "md",
      contents: [
        {
          type: "text",
          text: `อีก ${remaining} ใบ`,
          size: "lg",
          weight: "bold",
          wrap: true,
        },
        {
          type: "text",
          text: "เปิดกระดานเพื่อดูรายการทั้งหมด",
          size: "sm",
          color: "#6B7280",
          wrap: true,
        },
      ],
    },
    footer: boardFooter(baseUrl, status),
  };
}

function altText(count, status) {
  const text =
    count === 0
      ? status === "received"
        ? "ยังไม่มีออเดอร์ที่ต้องทำ"
        : "ไม่มีออเดอร์ที่กำลังส่ง"
      : status === "received"
        ? `รายการออเดอร์ ${count} ใบ`
        : `ออเดอร์กำลังส่ง ${count} ใบ`;

  return text.slice(0, MAX_ALT_TEXT_LENGTH);
}

function buildOrdersMessage({ orders, appBaseUrl, status }) {
  const baseUrl = appBaseUrl.replace(/\/+$/, "");
  const cards =
    orders.length <= MAX_BUBBLES ? orders : orders.slice(0, MAX_BUBBLES - 1);
  const remaining = orders.length - cards.length;

  const bubbles =
    orders.length === 0
      ? [emptyBubble(baseUrl, status)]
      : [
          ...cards.map((order) => orderBubble(order, baseUrl, status)),
          ...(remaining > 0 ? [moreBubble(remaining, baseUrl, status)] : []),
        ];

  return {
    type: "flex",
    altText: altText(orders.length, status),
    contents:
      bubbles.length === 1 ? bubbles[0] : { type: "carousel", contents: bubbles },
  };
}

// ---------------------------------------------------------------- fixtures

const BASE_URL = "https://pos.example.com";

const THAI_LONG =
  "ชาไทย 1 แก้ว หวานน้อย ไม่ใส่น้ำแข็ง แยกแก้วด้วยนะคะ แล้วก็ขอโกโก้ปั่น 2 แก้ว หวานปกติ " +
  "กับชาเขียวนม 1 แก้ว หวาน 50% รวมเป็น 4 แก้วค่ะ ขอบคุณค่ะ";

/** grapheme เดียวที่กิน byte มากที่สุดในทางปฏิบัติ (ตระกูลอีโมจิ ZWJ) */
const HEAVY_GRAPHEME = "👨‍👩‍👧‍👦";

function fixtureOrder(index, { messageCount = 1, body = THAI_LONG } = {}) {
  const createdAt = new Date(
    Date.UTC(2026, 11, 15, 3, 20 + index, 0),
  ).toISOString();

  return {
    id: `00000000-0000-4000-8000-${String(index).padStart(12, "0")}`,
    orderNumber: `261215-${String(index + 1).padStart(3, "0")}`,
    version: 1,
    createdAt,
    total: 12000 + index * 500,
    unmatched: index % 4 === 0,
    items: [
      { name: "ชาไทย", quantity: 1 },
      { name: "โกโก้ปั่น", quantity: 2 },
      { name: "ชาเขียวนม", quantity: 1 },
    ],
    messages: Array.from({ length: messageCount }, (_, messageIndex) => ({
      body: `${body} (${messageIndex + 1})`,
    })),
  };
}

const CASES = [
  {
    name: "typical",
    label: "3 ใบ · ข้อความ 1–2 บรรทัด",
    orders: [0, 1, 2].map((index) =>
      fixtureOrder(index, {
        messageCount: index === 0 ? 2 : 1,
        body: index === 0 ? "ชาไทย 1 แก้ว หวานน้อย" : "โกโก้ปั่น 2 แก้ว",
      }),
    ),
  },
  {
    name: "worst-7",
    label: "7 ใบ · 7 ข้อความยาวต่อใบ (worst case)",
    orders: Array.from({ length: 7 }, (_, index) =>
      fixtureOrder(index, { messageCount: 7 }),
    ),
  },
  {
    name: "worst-11",
    label: "11 ใบ · 7 ข้อความยาวต่อใบ (cap ที่ 4 + อีก 7)",
    orders: Array.from({ length: 11 }, (_, index) =>
      fixtureOrder(index, { messageCount: 7 }),
    ),
  },
  {
    name: "worst-emoji",
    label: "5 ใบ · อีโมจิ ZWJ หนักสุดต่อ grapheme (เพดาน byte จริง)",
    orders: Array.from({ length: 5 }, (_, index) =>
      fixtureOrder(index, { messageCount: 7, body: HEAVY_GRAPHEME.repeat(60) }),
    ),
  },
];

// ------------------------------------------------------------- measurement

function bodyOf(message) {
  return { messages: [message] };
}

function measureBuild(orders) {
  const runs = 200;
  const samples = [];

  for (let index = 0; index < runs; index += 1) {
    const started = performance.now();
    buildOrdersMessage({ orders, appBaseUrl: BASE_URL, status: "received" });
    samples.push(performance.now() - started);
  }

  samples.sort((left, right) => left - right);
  return {
    median: samples[Math.floor(runs / 2)],
    p95: samples[Math.floor(runs * 0.95)],
  };
}

function bubblesOf(message) {
  return message.contents.type === "bubble"
    ? [message.contents]
    : message.contents.contents;
}

function visibleTextCount(bubble) {
  const collect = (node) => {
    if (!node) return 0;
    if (node.type === "text") return node.text.length;
    if (Array.isArray(node.contents)) {
      return node.contents.reduce((sum, child) => sum + collect(child), 0);
    }
    return 0;
  };

  return collect(bubble.header) + collect(bubble.body) + collect(bubble.footer);
}

function main() {
  const results = [];

  for (const testCase of CASES) {
    const message = buildOrdersMessage({
      orders: testCase.orders,
      appBaseUrl: BASE_URL,
      status: "received",
    });

    const body = bodyOf(message);
    const bytes = Buffer.byteLength(JSON.stringify(body), "utf8");
    const timing = measureBuild(testCase.orders);
    const bubbles = bubblesOf(message);
    const longestText = Math.max(
      ...bubbles.flatMap((bubble) => {
        const collect = (node) => {
          if (!node) return [];
          if (node.type === "text") return [node.text.length];
          if (Array.isArray(node.contents)) return node.contents.flatMap(collect);
          return [];
        };
        return [
          ...collect(bubble.header),
          ...collect(bubble.body),
          ...collect(bubble.footer),
        ];
      }),
    );

    results.push({
      name: testCase.name,
      label: testCase.label,
      bytes,
      median: timing.median,
      p95: timing.p95,
      bubbles: bubbles.length,
      visibleText: bubbles.reduce(
        (sum, bubble) => sum + visibleTextCount(bubble),
        0,
      ),
      longestText,
      body,
      message,
    });
  }

  console.log("");
  console.log("การ์ดออเดอร์แบบใหม่ (mega + ข้อความลูกค้าเต็ม + เวลารับ)");
  console.log("");

  for (const result of results) {
    console.log(`• ${result.label}`);
    console.log(
      `  payload ${result.bytes.toLocaleString("en-US")} B · ${result.bubbles} บับเบิล · median ${result.median.toFixed(2)} ms · p95 ${result.p95.toFixed(2)} ms`,
    );
    console.log("");
  }

  console.log(
    `เพดาน payload ที่ตั้งไว้: ${MAX_PAYLOAD_BYTES.toLocaleString("en-US")} B`,
  );
  console.log("");

  let failed = false;
  for (const result of results) {
    const ratio = (result.bytes / MAX_PAYLOAD_BYTES) * 100;
    const ok = result.bytes < MAX_PAYLOAD_BYTES && result.bubbles <= MAX_BUBBLES;
    if (!ok) failed = true;
    console.log(
      `${ok ? "✔" : "✖"} ${result.name}: ${ratio.toFixed(1)}% ของเพดาน · ${result.bubbles} บับเบิล · ข้อความยาวสุด ${result.longestText} ตัวอักษร`,
    );
  }

  return { results, failed };
}

async function writeOutputs(results) {
  await mkdir(OUT_DIR, { recursive: true });

  for (const result of results) {
    await writeFile(
      join(OUT_DIR, `contents-${result.name}.json`),
      `${JSON.stringify(result.message.contents, null, 2)}\n`,
      "utf8",
    );
    await writeFile(
      join(OUT_DIR, `body-${result.name}.json`),
      `${JSON.stringify(result.body, null, 2)}\n`,
      "utf8",
    );
  }

  console.log("");
  console.log(`เขียนไฟล์แล้วที่ ${OUT_DIR}`);
  console.log("วางไฟล์ contents-*.json ใน https://developers.line.biz/flex-simulator/");
  console.log("");
}

const { results, failed } = main();
await writeOutputs(results);
process.exitCode = failed ? 1 : 0;
