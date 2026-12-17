import { describe, expect, it, vi } from "vitest";

import {
  createLineReplyClient,
  LineLoadingError,
  LineReplyError,
  MAX_MESSAGES_PER_REPLY,
} from "@/src/line/client";

const TEXT_MESSAGE = { type: "text" as const, text: "ผูกแล้ว" };

describe("createLineReplyClient", () => {
  it("ส่งข้อความผ่าน endpoint reply เท่านั้น", async () => {
    const fetchMock = vi.fn(async () => new Response("{}", { status: 200 }));
    const client = createLineReplyClient({
      accessToken: "test-access-token",
      fetch: fetchMock as unknown as typeof fetch,
    });

    await client.reply({ replyToken: "rt-1", messages: [TEXT_MESSAGE] });

    expect(fetchMock).toHaveBeenCalledTimes(1);
    const [url, init] = fetchMock.mock.calls[0] as unknown as [
      string,
      RequestInit,
    ];

    expect(url).toBe("https://api.line.me/v2/bot/message/reply");
    expect(init.method).toBe("POST");
    expect((init.headers as Record<string, string>).authorization).toBe(
      "Bearer test-access-token",
    );
    expect(JSON.parse(String(init.body))).toEqual({
      replyToken: "rt-1",
      messages: [TEXT_MESSAGE],
    });
  });

  it("ส่ง Flex message ผ่าน reply ได้โดยไม่แปลงเนื้อหา", async () => {
    const fetchMock = vi.fn(async () => new Response("{}", { status: 200 }));
    const client = createLineReplyClient({
      accessToken: "test-access-token",
      fetch: fetchMock as unknown as typeof fetch,
    });

    const flex = {
      type: "flex" as const,
      altText: "รายการออเดอร์ 1 ใบ",
      contents: { type: "carousel", contents: [] },
    };

    await client.reply({ replyToken: "rt-flex", messages: [flex] });

    const [, init] = fetchMock.mock.calls[0] as unknown as [string, RequestInit];
    expect(JSON.parse(String(init.body))).toEqual({
      replyToken: "rt-flex",
      messages: [flex],
    });
  });

  it("ปฏิเสธเมื่อส่งเกินจำนวน message objects ที่ LINE รับได้", async () => {
    const fetchMock = vi.fn();
    const client = createLineReplyClient({
      accessToken: "test-access-token",
      fetch: fetchMock as unknown as typeof fetch,
    });

    await expect(
      client.reply({
        replyToken: "rt-many",
        messages: Array.from({ length: MAX_MESSAGES_PER_REPLY + 1 }, () => ({
          ...TEXT_MESSAGE,
        })),
      }),
    ).rejects.toThrow(LineReplyError);

    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("ชี้ endpoint ไปที่ base URL ของ stub ได้ (สำหรับทดสอบบนเครื่อง)", async () => {
    const fetchMock = vi.fn(async () => new Response("{}", { status: 200 }));
    const client = createLineReplyClient({
      accessToken: "test-access-token",
      baseUrl: "http://127.0.0.1:3100/",
      fetch: fetchMock as unknown as typeof fetch,
    });

    await client.reply({ replyToken: "rt-stub", messages: [TEXT_MESSAGE] });

    const [url] = fetchMock.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe("http://127.0.0.1:3100/v2/bot/message/reply");
  });

  it("รับ base URL ของ stub ที่เป็น localhost หรือ IPv6 loopback", async () => {
    for (const baseUrl of [
      "http://localhost:3100",
      "http://[::1]:3100",
    ]) {
      const fetchMock = vi.fn(async () => new Response("{}", { status: 200 }));
      const client = createLineReplyClient({
        accessToken: "test-access-token",
        baseUrl,
        fetch: fetchMock as unknown as typeof fetch,
      });

      await client.reply({ replyToken: "rt-loopback", messages: [TEXT_MESSAGE] });

      const [url] = fetchMock.mock.calls[0] as unknown as [string, RequestInit];
      expect(url).toBe(`${baseUrl}/v2/bot/message/reply`);
    }
  });

  it("ไม่ส่ง token ไป host ที่ไม่ใช่ localhost แม้ตั้ง base URL ไว้", async () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    const fetchMock = vi.fn(async () => new Response("{}", { status: 200 }));
    const client = createLineReplyClient({
      accessToken: "test-access-token",
      baseUrl: "https://line-stub.example.com",
      fetch: fetchMock as unknown as typeof fetch,
    });

    await client.reply({ replyToken: "rt-remote", messages: [TEXT_MESSAGE] });

    const [url] = fetchMock.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe("https://api.line.me/v2/bot/message/reply");
    expect(warn).toHaveBeenCalledOnce();
    warn.mockRestore();
  });

  it("ไม่ตั้ง base URL แล้วยังใช้ endpoint จริงของ LINE", async () => {
    const fetchMock = vi.fn(async () => new Response("{}", { status: 200 }));
    const client = createLineReplyClient({
      accessToken: "test-access-token",
      fetch: fetchMock as unknown as typeof fetch,
    });

    await client.reply({ replyToken: "rt-official", messages: [TEXT_MESSAGE] });

    const [url] = fetchMock.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe("https://api.line.me/v2/bot/message/reply");
  });

  it("โยน error พร้อม status เมื่อ LINE ตอบไม่สำเร็จ", async () => {
    const client = createLineReplyClient({
      accessToken: "test-access-token",
      fetch: (async () =>
        new Response("invalid reply token", { status: 400 })) as typeof fetch,
    });

    await expect(
      client.reply({ replyToken: "rt-used", messages: [TEXT_MESSAGE] }),
    ).rejects.toMatchObject({ status: 400 });
  });

  it("ไม่ส่งคำขอถ้าไม่มี reply token (ห้าม fallback ไป push)", async () => {
    const fetchMock = vi.fn();
    const client = createLineReplyClient({
      accessToken: "test-access-token",
      fetch: fetchMock as unknown as typeof fetch,
    });

    await expect(
      client.reply({ replyToken: "", messages: [TEXT_MESSAGE] }),
    ).rejects.toThrow(LineReplyError);
    expect(fetchMock).not.toHaveBeenCalled();
  });
});

describe("createLineReplyClient.startLoading", () => {
  it("เรียก loading indicator ในแชต 1:1 ด้วยค่าเริ่มต้น 5 วินาที", async () => {
    const fetchMock = vi.fn(async () => new Response("{}", { status: 200 }));
    const client = createLineReplyClient({
      accessToken: "test-access-token",
      fetch: fetchMock as unknown as typeof fetch,
    });

    await client.startLoading({ chatId: "Ustaff-1" });

    expect(fetchMock).toHaveBeenCalledTimes(1);
    const [url, init] = fetchMock.mock.calls[0] as unknown as [
      string,
      RequestInit,
    ];

    expect(url).toBe("https://api.line.me/v2/bot/chat/loading/start");
    expect(init.method).toBe("POST");
    expect((init.headers as Record<string, string>).authorization).toBe(
      "Bearer test-access-token",
    );
    expect(JSON.parse(String(init.body))).toEqual({
      chatId: "Ustaff-1",
      loadingSeconds: 5,
    });
  });

  it("ใช้ base URL ของ stub และส่ง loadingSeconds ตามที่ขอ", async () => {
    const fetchMock = vi.fn(async () => new Response("{}", { status: 200 }));
    const client = createLineReplyClient({
      accessToken: "test-access-token",
      baseUrl: "http://127.0.0.1:3100",
      fetch: fetchMock as unknown as typeof fetch,
    });

    await client.startLoading({ chatId: "Ustaff-2", loadingSeconds: 10 });

    const [url, init] = fetchMock.mock.calls[0] as unknown as [
      string,
      RequestInit,
    ];
    expect(url).toBe("http://127.0.0.1:3100/v2/bot/chat/loading/start");
    expect(JSON.parse(String(init.body))).toEqual({
      chatId: "Ustaff-2",
      loadingSeconds: 10,
    });
  });

  it("ปฏิเสธ loadingSeconds ที่ไม่อยู่ใน 5–60 หรือหาร 5 ไม่ลงตัว", async () => {
    const fetchMock = vi.fn();
    const client = createLineReplyClient({
      accessToken: "test-access-token",
      fetch: fetchMock as unknown as typeof fetch,
    });

    for (const loadingSeconds of [0, 4, 6, 59, 61, 65]) {
      await expect(
        client.startLoading({ chatId: "Ustaff-1", loadingSeconds }),
      ).rejects.toThrow(LineLoadingError);
    }

    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("ไม่ส่งคำขอถ้าไม่มี chatId", async () => {
    const fetchMock = vi.fn();
    const client = createLineReplyClient({
      accessToken: "test-access-token",
      fetch: fetchMock as unknown as typeof fetch,
    });

    await expect(
      client.startLoading({ chatId: "" }),
    ).rejects.toThrow(LineLoadingError);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("โยน error พร้อม status เมื่อ LINE ตอบ loading ไม่สำเร็จ", async () => {
    const client = createLineReplyClient({
      accessToken: "test-access-token",
      fetch: (async () =>
        new Response("rate limited", { status: 429 })) as typeof fetch,
    });

    await expect(
      client.startLoading({ chatId: "Ustaff-1" }),
    ).rejects.toMatchObject({ name: "LineLoadingError", status: 429 });
  });
});
