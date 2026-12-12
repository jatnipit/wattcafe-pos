import { describe, expect, it, vi } from "vitest";

import { createLineReplyClient, LineReplyError } from "@/src/line/client";

describe("createLineReplyClient", () => {
  it("ส่งข้อความผ่าน endpoint reply เท่านั้น", async () => {
    const fetchMock = vi.fn(async () => new Response("{}", { status: 200 }));
    const client = createLineReplyClient({
      accessToken: "test-access-token",
      fetch: fetchMock as unknown as typeof fetch,
    });

    await client.reply({ replyToken: "rt-1", text: "ผูกแล้ว" });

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
      messages: [{ type: "text", text: "ผูกแล้ว" }],
    });
  });

  it("โยน error พร้อม status เมื่อ LINE ตอบไม่สำเร็จ", async () => {
    const client = createLineReplyClient({
      accessToken: "test-access-token",
      fetch: (async () =>
        new Response("invalid reply token", { status: 400 })) as typeof fetch,
    });

    await expect(
      client.reply({ replyToken: "rt-used", text: "ข้อความ" }),
    ).rejects.toMatchObject({ status: 400 });
  });

  it("ไม่ส่งคำขอถ้าไม่มี reply token (ห้าม fallback ไป push)", async () => {
    const fetchMock = vi.fn();
    const client = createLineReplyClient({
      accessToken: "test-access-token",
      fetch: fetchMock as unknown as typeof fetch,
    });

    await expect(client.reply({ replyToken: "", text: "ข้อความ" })).rejects.toThrow(
      LineReplyError,
    );
    expect(fetchMock).not.toHaveBeenCalled();
  });
});
