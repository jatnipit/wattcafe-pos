#!/usr/bin/env node
/**
 * LINE Messaging API stub สำหรับทดสอบบนเครื่อง
 *
 * ใช้แทน api.line.me เมื่อต้องการตรวจว่าบอทส่งอะไรออกไป โดยไม่ยิง LINE จริง
 * และไม่ต้องแตะ LINE console:
 *
 *   1. npm run dev:line-stub
 *   2. ตั้ง LINE_API_BASE_URL=http://127.0.0.1:3100 ใน .env.local
 *   3. restart npm run dev แล้วรัน npm run dev:line-sim
 *
 * stub รับเฉพาะ path ของ Messaging API ขาออกและบันทึก body ไว้ให้ตรวจ
 * ไม่เก็บ authorization header และไม่พิมพ์ token ลง console
 */

import { createServer } from "node:http";

const DEFAULT_PORT = 3100;
const MAX_BODY_BYTES = 1_000_000;
const MAX_RECORDS = 200;
const OUTBOUND_PREFIX = "/v2/bot/message/";
/** loading indicator อยู่นอก prefix ของ message และไม่ใช่การส่งข้อความ */
const LOADING_PATH = "/v2/bot/chat/loading/start";
const OUTBOUND_KINDS = new Set([
  "reply",
  "push",
  "multicast",
  "broadcast",
  "narrowcast",
]);

const records = [];

function parseArgs(argv) {
  let port = DEFAULT_PORT;

  for (let index = 0; index < argv.length; index += 1) {
    const arg = argv[index];

    switch (arg) {
      case "--port": {
        const value = Number(argv[index + 1]);
        index += 1;
        if (!Number.isInteger(value) || value <= 0) {
          console.error("✖ --port ต้องเป็นเลขพอร์ต 1 ขึ้นไป");
          process.exit(1);
        }
        port = value;
        break;
      }
      case "--help":
      case "-h":
        console.log(`
LINE API stub (เครื่องเท่านั้น)

  npm run dev:line-stub [--port ${DEFAULT_PORT}]

ตั้งค่าใน .env.local:
  LINE_API_BASE_URL=http://127.0.0.1:${DEFAULT_PORT}

endpoint สำหรับตรวจผล:
  GET  /__stub/requests   รายการคำขอที่บอทส่งออก (body เต็ม)
  GET  /__stub/summary    จำนวน reply/push/multicast/broadcast/loading และ token ซ้ำ
  POST /__stub/reset      ล้างรายการ
  GET  /__stub/health     ตรวจว่า stub ทำงาน
`);
        process.exit(0);
        break;
      default:
        console.error(`✖ ไม่รู้จักตัวเลือก: ${arg}`);
        process.exit(1);
    }
  }

  return { port };
}

function readBody(request) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    let size = 0;

    request.on("data", (chunk) => {
      size += chunk.length;
      if (size > MAX_BODY_BYTES) {
        reject(new Error("body ใหญ่เกิน 1MB"));
        request.destroy();
        return;
      }
      chunks.push(chunk);
    });
    request.on("end", () => resolve(Buffer.concat(chunks).toString("utf8")));
    request.on("error", reject);
  });
}

function sendJson(response, status, value) {
  const body = JSON.stringify(value);
  response.writeHead(status, {
    "content-type": "application/json; charset=utf-8",
    "content-length": Buffer.byteLength(body),
  });
  response.end(body);
}

function countBubbles(contents) {
  if (!contents || typeof contents !== "object") return 0;
  if (contents.type === "bubble") return 1;
  if (contents.type === "carousel" && Array.isArray(contents.contents)) {
    return contents.contents.length;
  }
  return 0;
}

function summarizeMessages(messages) {
  if (!Array.isArray(messages)) return [];

  return messages.map((message) => {
    const summary = { type: message?.type ?? "unknown" };

    if (typeof message?.altText === "string") summary.altText = message.altText;
    if (typeof message?.text === "string") {
      summary.textLength = message.text.length;
    }
    if (message?.type === "flex") {
      summary.bubbles = countBubbles(message.contents);
      summary.bytes = Buffer.byteLength(JSON.stringify(message.contents));
    }

    return summary;
  });
}

function recordOutbound({ kind, path, body, bytes }) {
  const parsed = body ? JSON.parse(body) : {};
  const entry = {
    at: new Date().toISOString(),
    kind,
    path,
    replyToken:
      typeof parsed.replyToken === "string" ? parsed.replyToken : null,
    messageCount: Array.isArray(parsed.messages) ? parsed.messages.length : 0,
    messages: summarizeMessages(parsed.messages),
    bytes,
    body: parsed,
  };

  records.push(entry);
  if (records.length > MAX_RECORDS) records.shift();

  const token = entry.replyToken ? `${entry.replyToken.slice(0, 10)}…` : "-";
  const summary = entry.messages
    .map((message) => {
      if (message.type === "flex") {
        return `flex(${message.bubbles} bubbles) "${message.altText ?? ""}"`;
      }
      if (message.textLength !== undefined) {
        return `text(${message.textLength} chars)`;
      }
      return message.type;
    })
    .join(", ");

  console.log(
    `[line-stub] ${kind.padEnd(9)} token=${token} messages=${entry.messageCount} ${summary}`,
  );
}

function recordLoading({ path, body, bytes }) {
  const parsed = body ? JSON.parse(body) : {};
  const entry = {
    at: new Date().toISOString(),
    kind: "loading",
    path,
    chatId: typeof parsed.chatId === "string" ? parsed.chatId : null,
    loadingSeconds:
      typeof parsed.loadingSeconds === "number" ? parsed.loadingSeconds : null,
    messageCount: 0,
    messages: [],
    bytes,
    body: parsed,
  };

  records.push(entry);
  if (records.length > MAX_RECORDS) records.shift();

  const chat = entry.chatId ? `${entry.chatId.slice(0, 10)}…` : "-";
  console.log(
    `[line-stub] loading   chat=${chat} seconds=${entry.loadingSeconds ?? "-"}`,
  );
}

function summarize() {
  const counts = {
    reply: 0,
    push: 0,
    multicast: 0,
    broadcast: 0,
    narrowcast: 0,
    loading: 0,
  };
  const tokenUses = new Map();

  for (const record of records) {
    counts[record.kind] += 1;

    if (record.replyToken) {
      tokenUses.set(
        record.replyToken,
        (tokenUses.get(record.replyToken) ?? 0) + 1,
      );
    }
  }

  return {
    ...counts,
    total: records.length,
    usedReplyTokens: tokenUses.size,
    reusedReplyTokens: [...tokenUses.values()].filter((uses) => uses > 1)
      .length,
  };
}

async function main() {
  const { port } = parseArgs(process.argv.slice(2));

  const server = createServer(async (request, response) => {
    const pathname = new URL(
      request.url ?? "/",
      `http://127.0.0.1:${port}`,
    ).pathname;

    try {
      if (request.method === "GET" && pathname === "/__stub/health") {
        sendJson(response, 200, { ok: true });
        return;
      }

      if (request.method === "GET" && pathname === "/__stub/summary") {
        sendJson(response, 200, summarize());
        return;
      }

      if (request.method === "GET" && pathname === "/__stub/requests") {
        sendJson(response, 200, { requests: records });
        return;
      }

      if (request.method === "POST" && pathname === "/__stub/reset") {
        records.length = 0;
        sendJson(response, 200, { ok: true });
        return;
      }

      if (request.method === "POST" && pathname === LOADING_PATH) {
        const body = await readBody(request);
        recordLoading({
          path: pathname,
          body,
          bytes: Buffer.byteLength(body),
        });

        sendJson(response, 200, {});
        return;
      }

      if (
        request.method === "POST" &&
        pathname.startsWith(OUTBOUND_PREFIX)
      ) {
        const kind = pathname.slice(OUTBOUND_PREFIX.length);
        if (!OUTBOUND_KINDS.has(kind)) {
          sendJson(response, 404, { error: "unknown LINE endpoint", pathname });
          return;
        }

        const body = await readBody(request);
        recordOutbound({
          kind,
          path: pathname,
          body,
          bytes: Buffer.byteLength(body),
        });

        // ตอบ 200 ทุก kind เพื่อให้เห็นชัดว่ามีการเรียก push ถ้าโค้ดเผลอทำ
        sendJson(response, 200, {});
        return;
      }

      sendJson(response, 404, { error: "not found", pathname });
    } catch (error) {
      sendJson(response, 500, {
        error: error instanceof Error ? error.message : String(error),
      });
    }
  });

  server.listen(port, "127.0.0.1", () => {
    console.log(`LINE API stub: http://127.0.0.1:${port}`);
    console.log(
      `ตั้ง LINE_API_BASE_URL=http://127.0.0.1:${port} ใน .env.local แล้ว restart npm run dev`,
    );
    console.log("ตรวจผล: GET /__stub/summary หรือ GET /__stub/requests");
  });

  const stop = () => server.close(() => process.exit(0));
  process.on("SIGINT", stop);
  process.on("SIGTERM", stop);
}

main().catch((error) => {
  console.error(`✖ ${error instanceof Error ? error.message : String(error)}`);
  process.exit(1);
});
