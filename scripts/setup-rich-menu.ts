#!/usr/bin/env node
/**
 * ติดตั้ง Rich Menu 3 ปุ่มให้ LINE OA (ticket 12)
 *
 * รันด้วย token ของ channel เอง ไม่พิมพ์ secret และรันซ้ำได้โดยไม่ทิ้งเมนูซ้ำ:
 * ทุกครั้งจะสร้างเมนูใหม่ ตั้งเป็น default แล้วลบเมนูชื่อเดียวกันของรอบก่อน
 * ถ้าอัปโหลดรูปหรือตั้ง default ไม่สำเร็จจะลบเมนูใหม่ทิ้งก่อน error
 *
 * ใช้:
 *   npm run line:rich-menu -- --dry-run            ตรวจรูป/config โดยไม่เรียก LINE
 *   npm run line:rich-menu                         สร้าง/อัปเดตเมนูจริง
 *   node --env-file-if-exists=.env.hosted scripts/setup-rich-menu.ts
 *   npm run line:rich-menu -- --image path/to/menu.png
 */

import { readFileSync } from "node:fs";
import { isAbsolute, resolve } from "node:path";
import { pathToFileURL } from "node:url";

import { buildOrderListData } from "../src/line/postback.ts";

export const RICH_MENU_WIDTH = 2500;
export const RICH_MENU_HEIGHT = 843;
export const RICH_MENU_NAME = "Watt Cafe Staff";
export const RICH_MENU_CHAT_BAR_TEXT = "เมนูร้าน";

const RICH_MENU_API = "https://api.line.me";
const RICH_MENU_DATA_API = "https://api-data.line.me";
const MAX_IMAGE_BYTES = 1_000_000;
const MIN_IMAGE_WIDTH = 800;
const MAX_IMAGE_WIDTH = 2500;
const MIN_IMAGE_HEIGHT = 250;
/** LINE จำกัดความสูงของ Rich Menu ไว้ที่ 1686 px */
const MAX_IMAGE_HEIGHT = 1686;
const MIN_ASPECT_RATIO = 1.45;
/** LINE รับเฉพาะ PNG/JPEG; ไฟล์เริ่มต้นเป็น PNG ที่ commit ไว้ */
const DEFAULT_IMAGE_PATH = new URL("./assets/rich-menu.png", import.meta.url);

export type RichMenuArea = {
  bounds: { x: number; y: number; width: number; height: number };
  action:
    | { type: "postback"; data: string }
    | { type: "uri"; uri: string };
};

export type RichMenuConfig = {
  size: { width: number; height: number };
  selected: false;
  name: string;
  chatBarText: string;
  areas: RichMenuArea[];
};

export type RichMenuImage = {
  data: Uint8Array;
  contentType: "image/png" | "image/jpeg";
  width: number;
  height: number;
};

export type ExistingRichMenu = { richMenuId: string; name: string };

type FetchLike = (
  input: RequestInfo | URL,
  init?: RequestInit,
) => Promise<Response>;

function normalizeBaseUrl(value: string): string {
  let url: URL;
  try {
    url = new URL(value);
  } catch {
    throw new Error(
      "APP_BASE_URL/--base-url ต้องเป็น URL เต็มที่ขึ้นต้นด้วย http:// หรือ https://",
    );
  }

  if (url.protocol !== "http:" && url.protocol !== "https:") {
    throw new Error(
      "APP_BASE_URL/--base-url ต้องเป็น URL เต็มที่ขึ้นต้นด้วย http:// หรือ https://",
    );
  }

  return value.replace(/\/+$/, "");
}

/**
 * สร้าง config สำหรับ 3 ปุ่มเต็มความกว้าง: ออเดอร์ใหม่ / กำลังส่ง / เปิดกระดาน
 *
 * ขนาด config ต้องเท่ากับรูปที่อัปโหลด LINE จึงรับ width/height จากรูปจริง
 */
export function buildRichMenuConfig(input: {
  appBaseUrl: string;
  width: number;
  height: number;
}): RichMenuConfig {
  const baseUrl = normalizeBaseUrl(input.appBaseUrl);
  const column = Math.floor(input.width / 3);
  const lastWidth = input.width - column * 2;

  return {
    size: { width: input.width, height: input.height },
    selected: false,
    name: RICH_MENU_NAME,
    chatBarText: RICH_MENU_CHAT_BAR_TEXT,
    areas: [
      {
        bounds: { x: 0, y: 0, width: column, height: input.height },
        action: {
          type: "postback",
          data: buildOrderListData("received"),
        },
      },
      {
        bounds: { x: column, y: 0, width: column, height: input.height },
        action: {
          type: "postback",
          data: buildOrderListData("delivering"),
        },
      },
      {
        bounds: {
          x: column * 2,
          y: 0,
          width: lastWidth,
          height: input.height,
        },
        action: {
          type: "uri",
          uri: `${baseUrl}/?openExternalBrowser=1`,
        },
      },
    ],
  };
}

/** เมนูชื่อเดียวกันจากรอบก่อน — ลบทิ้งหลังตั้งเมนูใหม่เป็น default สำเร็จ */
export function staleRichMenuIds(
  existing: ExistingRichMenu[],
): string[] {
  return existing
    .filter((menu) => menu.name === RICH_MENU_NAME)
    .map((menu) => menu.richMenuId);
}

function readImageMeta(data: Uint8Array): {
  contentType: "image/png" | "image/jpeg";
  width: number;
  height: number;
} {
  const pngSignature = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];
  if (
    data.length >= 24 &&
    pngSignature.every((byte, index) => data[index] === byte) &&
    String.fromCharCode(...data.subarray(12, 16)) === "IHDR"
  ) {
    const view = new DataView(data.buffer, data.byteOffset, data.byteLength);
    return {
      contentType: "image/png",
      width: view.getUint32(16),
      height: view.getUint32(20),
    };
  }

  if (data.length >= 4 && data[0] === 0xff && data[1] === 0xd8) {
    const sofMarkers = new Set([
      0xc0, 0xc1, 0xc2, 0xc3, 0xc5, 0xc6, 0xc7, 0xc9, 0xca, 0xcb, 0xcd, 0xce,
      0xcf,
    ]);
    let offset = 2;

    while (offset + 3 < data.length) {
      if (data[offset] !== 0xff) {
        offset += 1;
        continue;
      }

      const marker = data[offset + 1];

      // 0xFF ที่ซ้ำกันเป็น fill byte และ 0x01 คือ TEM ซึ่งไม่มี length
      if (marker === 0xff) {
        offset += 1;
        continue;
      }
      if (marker === 0x01 || marker === 0xd8 || marker === 0xd9) {
        offset += 2;
        continue;
      }

      const length = (data[offset + 2] << 8) | data[offset + 3];
      if (sofMarkers.has(marker) && offset + 8 < data.length) {
        return {
          contentType: "image/jpeg",
          height: (data[offset + 5] << 8) | data[offset + 6],
          width: (data[offset + 7] << 8) | data[offset + 8],
        };
      }
      if (length < 2) break;
      offset += 2 + length;
    }
  }

  throw new Error("รูป Rich Menu ต้องเป็น PNG หรือ JPEG");
}

/**
 * ตรวจรูปตามข้อจำกัดของ LINE: PNG/JPEG, ไม่เกิน 1MB, กว้าง 800–2500,
 * สูงอย่างน้อย 250 และอัตราส่วนกว้าง/สูงอย่างน้อย 1.45
 */
export function validateRichMenuImage(data: Uint8Array): RichMenuImage {
  if (data.byteLength > MAX_IMAGE_BYTES) {
    throw new Error("รูป Rich Menu ต้องมีขนาดไม่เกิน 1MB");
  }

  const { contentType, width, height } = readImageMeta(data);

  if (width < MIN_IMAGE_WIDTH || width > MAX_IMAGE_WIDTH) {
    throw new Error(
      `รูป Rich Menu ต้องกว้าง ${MIN_IMAGE_WIDTH}–${MAX_IMAGE_WIDTH} px (ได้ ${width})`,
    );
  }
  if (height < MIN_IMAGE_HEIGHT || height > MAX_IMAGE_HEIGHT) {
    throw new Error(
      `รูป Rich Menu ต้องสูง ${MIN_IMAGE_HEIGHT}–${MAX_IMAGE_HEIGHT} px (ได้ ${height})`,
    );
  }
  if (width / height < MIN_ASPECT_RATIO) {
    throw new Error(
      `รูป Rich Menu ต้องมีอัตราส่วนกว้าง/สูงอย่างน้อย ${MIN_ASPECT_RATIO} (ได้ ${(width / height).toFixed(2)})`,
    );
  }

  return { data, contentType, width, height };
}

async function lineRequest(
  fetchImpl: FetchLike,
  token: string,
  url: string,
  init: RequestInit = {},
): Promise<Record<string, unknown> | null> {
  const headers = new Headers(init.headers);
  headers.set("authorization", `Bearer ${token}`);

  const response = await fetchImpl(url, { ...init, headers });

  if (!response.ok) {
    const detail = await response.text().catch(() => "");
    const path = new URL(url).pathname;
    throw new Error(
      `LINE ${init.method ?? "GET"} ${path} ตอบ ${response.status}` +
        (detail ? `: ${detail.slice(0, 300)}` : ""),
    );
  }

  if (response.status === 204) return null;
  return (await response.json().catch(() => null)) as Record<
    string,
    unknown
  > | null;
}

/**
 * สร้าง/แทนที่ Rich Menu จนสำเร็จ แล้วเก็บกวาดเมนูชื่อเดียวกันของรอบเก่า
 *
 * ลำดับ: list → create → upload image → set default → delete stale
 * ถ้าขั้นกลางล้ม จะลบเมนูใหม่ทิ้งเพื่อไม่ให้เหลือเมนูที่ไม่มีรูป/ไม่ถูกใช้
 */
export async function syncRichMenu(input: {
  token: string;
  appBaseUrl: string;
  image: RichMenuImage;
  fetchImpl?: FetchLike;
  log?: (message: string) => void;
}): Promise<{ richMenuId: string; deleted: number }> {
  const fetchImpl = input.fetchImpl ?? fetch;
  const log = input.log ?? (() => {});
  const config = buildRichMenuConfig({
    appBaseUrl: input.appBaseUrl,
    width: input.image.width,
    height: input.image.height,
  });

  const listed = await lineRequest(
    fetchImpl,
    input.token,
    `${RICH_MENU_API}/v2/bot/richmenu/list`,
  );
  const existing = ((listed?.richmenus ?? []) as ExistingRichMenu[]).filter(
    (menu) => typeof menu?.richMenuId === "string",
  );
  const stale = staleRichMenuIds(existing);

  log(
    stale.length > 0
      ? `พบเมนูชื่อ "${RICH_MENU_NAME}" ของรอบก่อน ${stale.length} รายการ จะลบหลังตั้งเมนูใหม่`
      : `ยังไม่มีเมนูชื่อ "${RICH_MENU_NAME}"`,
  );

  const created = await lineRequest(
    fetchImpl,
    input.token,
    `${RICH_MENU_API}/v2/bot/richmenu`,
    {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(config),
    },
  );
  const richMenuId = created?.richMenuId;
  if (typeof richMenuId !== "string") {
    throw new Error("LINE สร้าง Rich Menu แล้วแต่ไม่คืน richMenuId");
  }

  try {
    await lineRequest(
      fetchImpl,
      input.token,
      `${RICH_MENU_DATA_API}/v2/bot/richmenu/${richMenuId}/content`,
      {
        method: "POST",
        headers: { "content-type": input.image.contentType },
        body: new Blob([new Uint8Array(input.image.data)], {
          type: input.image.contentType,
        }),
      },
    );
    await lineRequest(
      fetchImpl,
      input.token,
      `${RICH_MENU_API}/v2/bot/user/all/richmenu/${richMenuId}`,
      { method: "POST" },
    );
  } catch (error) {
    try {
      await lineRequest(
        fetchImpl,
        input.token,
        `${RICH_MENU_API}/v2/bot/richmenu/${richMenuId}`,
        { method: "DELETE" },
      );
    } catch {
      // ลบไม่สำเร็จก็ยังต้องส่ง error เดิมกลับไปให้ผู้รันเห็นสาเหตุหลัก
    }
    throw error;
  }

  let deleted = 0;
  for (const staleId of stale) {
    try {
      await lineRequest(
        fetchImpl,
        input.token,
        `${RICH_MENU_API}/v2/bot/richmenu/${staleId}`,
        { method: "DELETE" },
      );
      deleted += 1;
    } catch (error) {
      // เมนูใหม่ใช้งานได้แล้ว การลบของเก่าล้มไม่ควรทำให้ทั้งงานล้ม
      log(
        `⚠ ลบเมนูเก่า ${staleId} ไม่สำเร็จ: ` +
          (error instanceof Error ? error.message : String(error)),
      );
    }
  }

  log(
    `ติดตั้ง Rich Menu "${RICH_MENU_NAME}" สำเร็จ (id=${richMenuId})` +
      (deleted > 0 ? ` และลบของเก่า ${deleted} รายการ` : ""),
  );

  return { richMenuId, deleted };
}

function requiredValue(
  argv: string[],
  index: number,
  flag: string,
): string {
  const value = argv[index + 1];

  if (!value || value.startsWith("-")) {
    throw new Error(`${flag} ต้องมีค่าต่อท้าย`);
  }

  return value;
}

function parseArgs(argv: string[]) {
  const options = {
    dryRun: false,
    imagePath: DEFAULT_IMAGE_PATH,
    appBaseUrl: process.env.APP_BASE_URL ?? "",
    help: false,
  };

  for (let index = 0; index < argv.length; index += 1) {
    const arg = argv[index];

    switch (arg) {
      case "--dry-run":
        options.dryRun = true;
        break;
      case "--image": {
        const value = requiredValue(argv, index, "--image");
        index += 1;
        options.imagePath = pathToFileURL(
          isAbsolute(value) ? value : resolve(value),
        );
        break;
      }
      case "--base-url": {
        options.appBaseUrl = requiredValue(argv, index, "--base-url");
        index += 1;
        break;
      }
      case "-h":
      case "--help":
        options.help = true;
        break;
      default:
        throw new Error(`ไม่รู้จักตัวเลือก: ${arg}`);
    }
  }

  return options;
}

function helpText(): string {
  return `
ติดตั้ง Rich Menu 3 ปุ่ม (ออเดอร์ใหม่ / กำลังส่ง / เปิดกระดาน)

  npm run line:rich-menu -- [ตัวเลือก]

ตัวเลือก:
  --dry-run            ตรวจรูปและแสดง config โดยไม่เรียก LINE
  --image <path>       รูป PNG/JPEG (ค่าเริ่มต้น scripts/assets/rich-menu.png)
  --base-url <url>     URL กระดานสำหรับปุ่มที่สาม (ค่าเริ่มต้น APP_BASE_URL)
  -h, --help           แสดงข้อความนี้

ต้องมี LINE_CHANNEL_ACCESS_TOKEN ของ channel ใน env
รันซ้ำได้: เมนูชื่อ "${RICH_MENU_NAME}" ของรอบก่อนจะถูกลบหลังเมนูใหม่พร้อมใช้งาน
`.trim();
}

async function main() {
  const options = parseArgs(process.argv.slice(2));

  if (options.help) {
    console.log(helpText());
    return;
  }

  if (!options.appBaseUrl && !options.dryRun) {
    throw new Error(
      "ต้องมี APP_BASE_URL หรือ --base-url สำหรับปุ่มเปิดกระดาน",
    );
  }

  const image = validateRichMenuImage(
    new Uint8Array(readFileSync(options.imagePath)),
  );
  const config = buildRichMenuConfig({
    // dry-run ใช้ placeholder เพื่อตรวจโครงสร้างได้แม้ยังไม่ตั้ง APP_BASE_URL
    appBaseUrl: options.appBaseUrl || "https://example.invalid",
    width: image.width,
    height: image.height,
  });

  console.log(
    `รูป: ${image.width}×${image.height} ${image.contentType} ` +
      `(${image.data.byteLength.toLocaleString("en-US")} bytes)`,
  );

  const token = process.env.LINE_CHANNEL_ACCESS_TOKEN;

  if (options.dryRun) {
    if (!options.appBaseUrl) {
      console.log(
        "dry-run: ไม่มี APP_BASE_URL/--base-url จึงใช้ https://example.invalid ในตัวอย่าง config",
      );
    }
    console.log(JSON.stringify(config, null, 2));
    console.log(
      token
        ? "dry-run: ตรวจ config แล้ว ยังไม่สร้าง/ลบเมนูบน LINE"
        : "dry-run: ไม่มี LINE_CHANNEL_ACCESS_TOKEN จึงตรวจได้เฉพาะรูป/config",
    );
    return;
  }

  if (!token) {
    throw new Error(
      "ต้องมี LINE_CHANNEL_ACCESS_TOKEN ใน env (เช่น .env.local หรือ .env.hosted)",
    );
  }

  await syncRichMenu({
    token,
    appBaseUrl: options.appBaseUrl,
    image,
    log: (message) => console.log(message),
  });
}

const invokedDirectly =
  process.argv[1] !== undefined &&
  import.meta.url === pathToFileURL(process.argv[1]).href;

if (invokedDirectly) {
  main().catch((error: unknown) => {
    console.error(
      `✖ ${error instanceof Error ? error.message : String(error)}`,
    );
    process.exitCode = 1;
  });
}
