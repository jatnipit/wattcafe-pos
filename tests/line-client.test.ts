import { describe, expect, it, vi } from "vitest";

import {
  createLineReplyClient,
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
