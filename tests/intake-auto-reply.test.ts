import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import {
  FINALIZE_DELAY_MS,
  FINALIZE_RETRY_MS,
  INTAKE_LOADING_SECONDS,
  runIntakeAutoReply,
  type IntakeAutoReplyDeps,
} from "@/src/line/intake-auto-reply";
import type { OrderCard } from "@/src/line/received-orders";
import type { FinalizeIntakeResult } from "@/src/messages/intake";

const CARD: OrderCard = {
  id: "order-1",
  orderNumber: "260101-001",
  version: 1,
  total: 4000,
  createdAt: "2026-01-01T02:00:00Z",
  unmatched: false,
  itemCount: 1,
  messages: [{ body: "โกโก้ปั่น 1 แก้ว" }],
};

function finalized(): FinalizeIntakeResult {
  return { outcome: "ok", fallbackCreated: false };
}

type Harness = {
  events: string[];
  deps: IntakeAutoReplyDeps;
  finalizeIntake: ReturnType<typeof vi.fn>;
  claimIntakeReply: ReturnType<typeof vi.fn>;
  loadReceivedOrders: ReturnType<typeof vi.fn>;
  reply: ReturnType<typeof vi.fn>;
  showLoading: ReturnType<typeof vi.fn>;
  onError: ReturnType<typeof vi.fn>;
};

function harness(
  overrides: Partial<IntakeAutoReplyDeps> = {},
): Harness {
  const events: string[] = [];

  const finalizeIntake = vi.fn(async () => {
    events.push("finalize");
    return finalized();
  });
  const claimIntakeReply = vi.fn(async () => {
    events.push("claim");
    return true;
  });
  const loadReceivedOrders = vi.fn(async () => {
    events.push("load");
    return [CARD];
  });
  const reply = vi.fn(async () => {
    events.push("reply");
  });
  const showLoading = vi.fn(async () => {
    events.push("loading");
  });
  const onError = vi.fn();

  return {
    events,
    finalizeIntake,
    claimIntakeReply,
    loadReceivedOrders,
    reply,
    showLoading,
    onError,
    deps: {
      finalizeIntake,
      claimIntakeReply,
      loadReceivedOrders,
      reply,
      showLoading,
      appBaseUrl: "https://test.example",
      onError,
      ...overrides,
    },
  };
}

beforeEach(() => {
  vi.useFakeTimers();
});

afterEach(() => {
  vi.useRealTimers();
});

describe("ตอบลิสต์อัตโนมัติหลังหน้าต่าง intake ปิด", () => {
  it("finalize เติมรายการก่อน แล้วตอบลิสต์ด้วย token ของข้อความนั้นครั้งเดียว", async () => {
    const h = harness();

    const run = runIntakeAutoReply(
      [{ orderId: "order-1", replyToken: "rt-1" }],
      h.deps,
    );

    await vi.advanceTimersByTimeAsync(FINALIZE_DELAY_MS - 1);
    expect(h.reply).not.toHaveBeenCalled();

    await vi.advanceTimersByTimeAsync(1);
    await run;

    expect(h.events).toEqual(["finalize", "claim", "load", "reply"]);
    expect(h.reply).toHaveBeenCalledTimes(1);
    expect(h.reply).toHaveBeenCalledWith({
      replyToken: "rt-1",
      messages: [
        expect.objectContaining({
          type: "flex",
          altText: "รายการออเดอร์ 1 ใบ",
        }),
      ],
    });
  });

  it("ปิดหน้าต่างทุกใบก่อนสร้างลิสต์ใบแรก", async () => {
    const h = harness();

    const run = runIntakeAutoReply(
      [
        { orderId: "order-a", replyToken: "rt-a" },
        { orderId: "order-b", replyToken: "rt-b" },
      ],
      h.deps,
    );

    await vi.advanceTimersByTimeAsync(FINALIZE_DELAY_MS);
    await run;

    expect(h.events.slice(0, 4)).toEqual([
      "finalize",
      "finalize",
      "claim",
      "load",
    ]);
    expect(h.events.filter((event) => event === "reply")).toHaveLength(2);
  });

  it("burst หลาย job ของใบเดียวกันตอบครั้งเดียวเมื่อ claim สำเร็จครั้งเดียว", async () => {
    const h = harness();
    let claimed = false;

    h.claimIntakeReply.mockImplementation(async () => {
      if (claimed) return false;
      claimed = true;
      return true;
    });

    const runs = ["rt-1", "rt-2", "rt-3"].map((replyToken) =>
      runIntakeAutoReply([{ orderId: "order-1", replyToken }], h.deps),
    );

    await vi.advanceTimersByTimeAsync(FINALIZE_DELAY_MS);
    await Promise.all(runs);

    expect(h.finalizeIntake).toHaveBeenCalledTimes(3);
    expect(h.reply).toHaveBeenCalledTimes(1);
    expect(h.reply.mock.calls[0][0].replyToken).toBe("rt-1");
  });

  it("หน้าต่างยังไม่ปิด ลองซ้ำหนึ่งครั้งแล้วเลิกโดยไม่ตอบ", async () => {
    const h = harness({
      finalizeIntake: vi.fn(async (): Promise<FinalizeIntakeResult> => ({
        outcome: "not_due",
        fallbackCreated: false,
      })),
    });

    const run = runIntakeAutoReply(
      [{ orderId: "order-1", replyToken: "rt-1" }],
      h.deps,
    );

    await vi.advanceTimersByTimeAsync(FINALIZE_DELAY_MS);
    expect(h.deps.finalizeIntake).toHaveBeenCalledTimes(1);

    await vi.advanceTimersByTimeAsync(FINALIZE_RETRY_MS);
    await run;

    expect(h.deps.finalizeIntake).toHaveBeenCalledTimes(2);
    expect(h.claimIntakeReply).not.toHaveBeenCalled();
    expect(h.reply).not.toHaveBeenCalled();
  });

  it("ใบที่ถูกปิดไปแล้วและมี job อื่นตอบไปแล้วจะไม่ตอบซ้ำ", async () => {
    const h = harness({
      finalizeIntake: vi.fn(async (): Promise<FinalizeIntakeResult> => ({
        outcome: "already_finalized",
        fallbackCreated: false,
      })),
    });

    h.claimIntakeReply.mockResolvedValue(false);

    const run = runIntakeAutoReply(
      [{ orderId: "order-1", replyToken: "rt-1" }],
      h.deps,
    );

    await vi.advanceTimersByTimeAsync(FINALIZE_DELAY_MS);
    await run;

    expect(h.claimIntakeReply).toHaveBeenCalledWith("order-1");
    expect(h.loadReceivedOrders).not.toHaveBeenCalled();
    expect(h.reply).not.toHaveBeenCalled();
  });

  it("reply token ใช้ไม่ได้ บันทึก log แล้วจบโดยไม่ลองใหม่", async () => {
    const error = new Error("LINE reply failed (400)");
    const h = harness();

    h.reply.mockRejectedValue(error);

    const run = runIntakeAutoReply(
      [{ orderId: "order-1", replyToken: "rt-1" }],
      h.deps,
    );

    await vi.advanceTimersByTimeAsync(FINALIZE_DELAY_MS);
    await run;

    expect(h.reply).toHaveBeenCalledTimes(1);
    expect(h.onError).toHaveBeenCalledWith(
      "line intake auto-reply failed",
      error,
    );
  });

  it("ไม่มี reply token ยัง finalize ให้ fallback แต่ไม่ตอบ", async () => {
    const h = harness();

    const run = runIntakeAutoReply([{ orderId: "order-1" }], h.deps);

    await vi.advanceTimersByTimeAsync(FINALIZE_DELAY_MS);
    await run;

    expect(h.finalizeIntake).toHaveBeenCalledWith("order-1");
    expect(h.claimIntakeReply).not.toHaveBeenCalled();
    expect(h.reply).not.toHaveBeenCalled();
  });

  it("finalize ล้มเหลวไม่ทำให้ job ล้มและไม่ตอบ", async () => {
    const error = new Error("database down");
    const h = harness({
      finalizeIntake: vi.fn(async () => {
        throw error;
      }),
    });

    const run = runIntakeAutoReply(
      [{ orderId: "order-1", replyToken: "rt-1" }],
      h.deps,
    );

    await vi.advanceTimersByTimeAsync(FINALIZE_DELAY_MS);
    await expect(run).resolves.toBeUndefined();

    expect(h.onError).toHaveBeenCalledWith("line intake finalize failed", error);
    expect(h.reply).not.toHaveBeenCalled();
  });

  it("แสดง loading indicator ก่อนรอหน้าต่าง แล้วตอบลิสต์ตามเดิม", async () => {
    const h = harness();

    const run = runIntakeAutoReply(
      [{ orderId: "order-1", replyToken: "rt-1", chatId: "Ustaff-1" }],
      h.deps,
    );

    await vi.advanceTimersByTimeAsync(0);
    expect(h.showLoading).toHaveBeenCalledTimes(1);
    expect(h.showLoading).toHaveBeenCalledWith({
      chatId: "Ustaff-1",
      loadingSeconds: INTAKE_LOADING_SECONDS,
    });
    expect(h.events[0]).toBe("loading");
    expect(h.reply).not.toHaveBeenCalled();

    await vi.advanceTimersByTimeAsync(FINALIZE_DELAY_MS);
    await run;

    expect(h.reply).toHaveBeenCalledTimes(1);
    expect(h.events).toEqual([
      "loading",
      "finalize",
      "claim",
      "load",
      "reply",
    ]);
  });

  it("loading ล้มเหลวไม่หยุดการตอบ", async () => {
    const error = new Error("loading failed");
    const h = harness();
    h.showLoading.mockRejectedValue(error);

    const run = runIntakeAutoReply(
      [{ orderId: "order-1", replyToken: "rt-1", chatId: "Ustaff-1" }],
      h.deps,
    );

    await vi.advanceTimersByTimeAsync(0);
    expect(h.onError).toHaveBeenCalledWith("line intake loading failed", error);

    await vi.advanceTimersByTimeAsync(FINALIZE_DELAY_MS);
    await run;

    expect(h.reply).toHaveBeenCalledTimes(1);
  });

  it("ไม่แสดง loading เมื่อไม่มี reply token หรือ chatId", async () => {
    const h = harness();

    const run = runIntakeAutoReply(
      [
        { orderId: "order-a", replyToken: "rt-a" },
        { orderId: "order-b", replyToken: "rt-b", chatId: "" },
        { orderId: "order-c", chatId: "Ustaff-c" },
      ],
      h.deps,
    );

    await vi.advanceTimersByTimeAsync(FINALIZE_DELAY_MS);
    await run;

    expect(h.showLoading).not.toHaveBeenCalled();
  });
});
