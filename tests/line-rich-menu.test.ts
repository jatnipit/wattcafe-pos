import { readFileSync } from "node:fs";

import { describe, expect, it } from "vitest";

import {
  buildRichMenuConfig,
  RICH_MENU_HEIGHT,
  RICH_MENU_NAME,
  RICH_MENU_WIDTH,
  staleRichMenuIds,
  syncRichMenu,
  validateRichMenuImage,
  type RichMenuImage,
} from "@/scripts/setup-rich-menu";
import { parseOrderPostback } from "@/src/line/postback";

const APP_BASE_URL = "https://pos.example.test/";

function png(width: number, height: number): Uint8Array {
  const buffer = Buffer.alloc(33);

  Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]).copy(buffer, 0);
  buffer.writeUInt32BE(13, 8);
  buffer.write("IHDR", 12, "ascii");
  buffer.writeUInt32BE(width, 16);
  buffer.writeUInt32BE(height, 20);

  return new Uint8Array(buffer);
}

function jpeg(width: number, height: number): Uint8Array {
  const buffer = Buffer.from([
    0xff, 0xd8,
    0xff, 0xe0, 0x00, 0x04, 0x00, 0x00,
    0xff, 0xc0, 0x00, 0x11, 0x08,
    (height >> 8) & 0xff, height & 0xff,
    (width >> 8) & 0xff, width & 0xff,
    0x03, 0x01, 0x11, 0x00, 0x02, 0x11, 0x01, 0x03, 0x11, 0x01,
    0xff, 0xd9,
  ]);

  return new Uint8Array(buffer);
}

function image(): RichMenuImage {
  return {
    data: new Uint8Array([1, 2, 3]),
    contentType: "image/png",
    width: RICH_MENU_WIDTH,
    height: RICH_MENU_HEIGHT,
  };
}

type Call = {
  method: string;
  url: string;
  body?: unknown;
  headers?: HeadersInit;
};

function fakeLine(calls: Call[], options: {
  menus?: { richMenuId: string; name: string }[];
  failUpload?: boolean;
  failDeleteIds?: string[];
} = {}) {
  return async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = String(input);
    const method = init?.method ?? "GET";
    calls.push({
      method,
      url,
      headers: init?.headers,
      body:
        typeof init?.body === "string"
          ? JSON.parse(init.body)
          : init?.body ?? undefined,
    });

    if (url.endsWith("/v2/bot/richmenu/list")) {
      return Response.json({ richmenus: options.menus ?? [] });
    }
    if (url.endsWith("/v2/bot/richmenu") && method === "POST") {
      return Response.json({ richMenuId: "new-menu" });
    }
    if (url.includes("/content")) {
      return options.failUpload
        ? new Response("boom", { status: 500 })
        : Response.json({});
    }
    if (
      method === "DELETE" &&
      options.failDeleteIds?.some((id) => url.endsWith(`/${id}`))
    ) {
      return new Response("cannot delete", { status: 500 });
    }
    return Response.json({});
  };
}

function postbackData(area: { action: { type: string; data?: string } }): string {
  if (area.action.type !== "postback" || typeof area.action.data !== "string") {
    throw new Error("expected postback action");
  }
  return area.action.data;
}

function uri(area: { action: { type: string; uri?: string } }): string {
  if (area.action.type !== "uri" || typeof area.action.uri !== "string") {
    throw new Error("expected uri action");
  }
  return area.action.uri;
}

describe("buildRichMenuConfig", () => {
  it("มี 3 พื้นที่เต็มความกว้างและสูงตามรูป", () => {
    const config = buildRichMenuConfig({
      appBaseUrl: APP_BASE_URL,
      width: RICH_MENU_WIDTH,
      height: RICH_MENU_HEIGHT,
    });

    expect(config.size).toEqual({
      width: RICH_MENU_WIDTH,
      height: RICH_MENU_HEIGHT,
    });
    expect(config.name).toBe(RICH_MENU_NAME);
    expect(config.chatBarText.length).toBeGreaterThan(0);
    expect(config.areas).toHaveLength(3);

    let x = 0;
    for (const area of config.areas) {
      expect(area.bounds.x).toBe(x);
      expect(area.bounds.y).toBe(0);
      expect(area.bounds.height).toBe(RICH_MENU_HEIGHT);
      x += area.bounds.width;
    }
    expect(x).toBe(RICH_MENU_WIDTH);
  });

  it("สองปุ่มแรกยิง postback ที่ handler อ่านได้", () => {
    const [received, delivering] = buildRichMenuConfig({
      appBaseUrl: APP_BASE_URL,
      width: RICH_MENU_WIDTH,
      height: RICH_MENU_HEIGHT,
    }).areas;

    expect(received.action.type).toBe("postback");
    expect(parseOrderPostback(postbackData(received))).toEqual({
      kind: "list",
      status: "received",
    });

    expect(delivering.action.type).toBe("postback");
    expect(parseOrderPostback(postbackData(delivering))).toEqual({
      kind: "list",
      status: "delivering",
    });
  });

  it("ปฏิเสธ base URL ที่ไม่ใช่ http(s)", () => {
    expect(() =>
      buildRichMenuConfig({
        appBaseUrl: "pos.example.test",
        width: RICH_MENU_WIDTH,
        height: RICH_MENU_HEIGHT,
      }),
    ).toThrow(/http/);
  });

  it("ปุ่มที่สามเปิดกระดานนอก LINE และตัด slash ท้าย base URL", () => {
    const [, , board] = buildRichMenuConfig({
      appBaseUrl: APP_BASE_URL,
      width: RICH_MENU_WIDTH,
      height: RICH_MENU_HEIGHT,
    }).areas;

    expect(board.action.type).toBe("uri");
    expect(uri(board)).toBe(
      "https://pos.example.test/?openExternalBrowser=1",
    );
  });
});

describe("staleRichMenuIds", () => {
  it("เลือกเฉพาะเมนูชื่อเดียวกัน ไม่แตะเมนูอื่น", () => {
    expect(
      staleRichMenuIds([
        { richMenuId: "a", name: RICH_MENU_NAME },
        { richMenuId: "b", name: "Other" },
        { richMenuId: "c", name: RICH_MENU_NAME },
      ]),
    ).toEqual(["a", "c"]);
  });

  it("ไม่มีของเดิมคืนลิสต์ว่าง", () => {
    expect(staleRichMenuIds([])).toEqual([]);
  });
});

describe("validateRichMenuImage", () => {
  it("รับ PNG/JPEG ที่ขนาดและอัตราส่วนผ่าน", () => {
    expect(validateRichMenuImage(png(2500, 843))).toMatchObject({
      width: 2500,
      height: 843,
      contentType: "image/png",
    });
    expect(validateRichMenuImage(jpeg(2000, 700))).toMatchObject({
      width: 2000,
      height: 700,
      contentType: "image/jpeg",
    });
  });

  it("รูปที่ commit ไว้ผ่านข้อจำกัดของ LINE จริง", () => {
    const data = new Uint8Array(
      readFileSync(new URL("../scripts/assets/rich-menu.png", import.meta.url)),
    );

    expect(validateRichMenuImage(data)).toMatchObject({
      width: RICH_MENU_WIDTH,
      height: RICH_MENU_HEIGHT,
      contentType: "image/png",
    });
    expect(data.byteLength).toBeLessThanOrEqual(1_000_000);
  });

  it("ปฏิเสธรูปที่แคบ/เตี้ย/อัตราส่วนไม่พอ/ใหญ่เกิน 1MB/ไม่ใช่รูป", () => {
    expect(() => validateRichMenuImage(png(799, 400))).toThrow(/กว้าง/);
    expect(() => validateRichMenuImage(png(1200, 249))).toThrow(/สูง/);
    expect(() => validateRichMenuImage(png(2500, 1687))).toThrow(/สูง/);
    expect(() => validateRichMenuImage(png(1000, 800))).toThrow(/อัตราส่วน/);

    const huge = png(2500, 843);
    const big = new Uint8Array(1_000_001);
    big.set(huge.subarray(0, 33));
    expect(() => validateRichMenuImage(big)).toThrow(/1MB/);

    expect(() => validateRichMenuImage(new Uint8Array([1, 2, 3]))).toThrow(
      /PNG|JPEG/,
    );
  });
});

describe("syncRichMenu", () => {
  it("รันครั้งแรกสร้าง อัปโหลด ตั้ง default และไม่ลบอะไร", async () => {
    const calls: Call[] = [];

    const result = await syncRichMenu({
      token: "test-token",
      appBaseUrl: APP_BASE_URL,
      image: image(),
      fetchImpl: fakeLine(calls),
    });

    expect(result).toEqual({ richMenuId: "new-menu", deleted: 0 });
    expect(calls.map((call) => `${call.method} ${call.url}`)).toEqual([
      "GET https://api.line.me/v2/bot/richmenu/list",
      "POST https://api.line.me/v2/bot/richmenu",
      "POST https://api-data.line.me/v2/bot/richmenu/new-menu/content",
      "POST https://api.line.me/v2/bot/user/all/richmenu/new-menu",
    ]);

    const upload = calls.find((call) => call.url.includes("/content"));
    const headers = new Headers(upload?.headers);
    expect(headers.get("authorization")).toBe("Bearer test-token");
    expect(headers.get("content-type")).toBe("image/png");
  });

  it("รันซ้ำลบเมนูชื่อเดียวกันของรอบเก่าแต่ไม่แตะเมนูอื่น", async () => {
    const calls: Call[] = [];

    const result = await syncRichMenu({
      token: "test-token",
      appBaseUrl: APP_BASE_URL,
      image: image(),
      fetchImpl: fakeLine(calls, {
        menus: [
          { richMenuId: "old-1", name: RICH_MENU_NAME },
          { richMenuId: "keep", name: "Other" },
          { richMenuId: "old-2", name: RICH_MENU_NAME },
        ],
      }),
    });

    expect(result).toEqual({ richMenuId: "new-menu", deleted: 2 });
    const deleted = calls
      .filter((call) => call.method === "DELETE")
      .map((call) => call.url);
    expect(deleted).toEqual([
      "https://api.line.me/v2/bot/richmenu/old-1",
      "https://api.line.me/v2/bot/richmenu/old-2",
    ]);
  });

  it("ลบเมนูเก่าไม่ครบก็ยังรายงานสำเร็จของเมนูใหม่", async () => {
    const calls: Call[] = [];
    const logs: string[] = [];

    const result = await syncRichMenu({
      token: "test-token",
      appBaseUrl: APP_BASE_URL,
      image: image(),
      fetchImpl: fakeLine(calls, {
        menus: [
          { richMenuId: "old-1", name: RICH_MENU_NAME },
          { richMenuId: "old-2", name: RICH_MENU_NAME },
        ],
        failDeleteIds: ["old-1"],
      }),
      log: (message) => logs.push(message),
    });

    expect(result).toEqual({ richMenuId: "new-menu", deleted: 1 });
    expect(logs.join("\n")).toContain("ลบเมนูเก่า old-1 ไม่สำเร็จ");
  });

  it("อัปโหลดรูปไม่สำเร็จแล้วลบเมนูใหม่ทิ้ง ไม่ทิ้งขยะ", async () => {
    const calls: Call[] = [];

    await expect(
      syncRichMenu({
        token: "test-token",
        appBaseUrl: APP_BASE_URL,
        image: image(),
        fetchImpl: fakeLine(calls, { failUpload: true }),
      }),
    ).rejects.toThrow(/500/);

    expect(calls.at(-1)).toMatchObject({
      method: "DELETE",
      url: "https://api.line.me/v2/bot/richmenu/new-menu",
    });
  });
});
