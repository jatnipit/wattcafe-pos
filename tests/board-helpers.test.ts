import { describe, expect, it } from "vitest";

import {
  bangkokDayStart,
  formatWaitingTime,
  groupBoardOrders,
  parseBoardTab,
} from "@/src/orders/board";

describe("bangkokDayStart", () => {
  it("คืนเที่ยงคืนเวลาไทยของวันเดียวกับเวลาที่ส่งเข้ามา", () => {
    // 2026-12-11 08:30 เวลาไทย = 2026-12-11T01:30:00Z
    const start = bangkokDayStart(new Date("2026-12-11T01:30:00.000Z"));

    expect(start.toISOString()).toBe("2026-12-10T17:00:00.000Z");
  });

  it("ยังเป็นวันเดิมเมื่อเวลาไทยยังไม่ถึงเที่ยงคืน แม้ UTC ขึ้นวันใหม่แล้ว", () => {
    // 2026-12-11 00:10 เวลาไทย = 2026-12-10T17:10:00Z
    const start = bangkokDayStart(new Date("2026-12-10T17:10:00.000Z"));

    expect(start.toISOString()).toBe("2026-12-10T17:00:00.000Z");
  });

  it("ข้ามวันเมื่อเวลาไทยผ่านเที่ยงคืนไปแล้ว", () => {
    // 2026-12-12 00:05 เวลาไทย = 2026-12-11T17:05:00Z
    const start = bangkokDayStart(new Date("2026-12-11T17:05:00.000Z"));

    expect(start.toISOString()).toBe("2026-12-11T17:00:00.000Z");
  });
});

describe("formatWaitingTime", () => {
  const now = new Date("2026-12-11T05:00:00.000Z");

  it("ต่ำกว่าหนึ่งนาที", () => {
    expect(formatWaitingTime(now, "2026-12-11T04:59:40.000Z")).toBe(
      "ไม่ถึง 1 นาที",
    );
  });

  it("นาที", () => {
    expect(formatWaitingTime(now, "2026-12-11T04:34:00.000Z")).toBe("26 นาที");
  });

  it("ชั่วโมงเต็ม", () => {
    expect(formatWaitingTime(now, "2026-12-11T03:00:00.000Z")).toBe("2 ชม.");
  });

  it("ชั่วโมงกับนาที", () => {
    expect(formatWaitingTime(now, "2026-12-11T03:48:00.000Z")).toBe(
      "1 ชม. 12 นาที",
    );
  });

  it("เวลาในอนาคตไม่ติดลบ", () => {
    expect(formatWaitingTime(now, "2026-12-11T05:10:00.000Z")).toBe(
      "ไม่ถึง 1 นาที",
    );
  });

  it("ค่าเวลาเสียคืนสตริงว่าง", () => {
    expect(formatWaitingTime(now, "ไม่ใช่เวลา")).toBe("");
  });
});

describe("parseBoardTab", () => {
  it("รับค่าที่รู้จักทั้งสามแท็บ", () => {
    expect(parseBoardTab("received")).toBe("received");
    expect(parseBoardTab("delivering")).toBe("delivering");
    expect(parseBoardTab("done")).toBe("done");
  });

  it("ไม่มีค่าให้กลับไปแท็บต้องทำ", () => {
    expect(parseBoardTab(undefined)).toBe("received");
  });

  it("ค่าแปลกหรือค่าเก่ากลับไปแท็บต้องทำ", () => {
    expect(parseBoardTab("active")).toBe("received");
    expect(parseBoardTab("")).toBe("received");
    expect(parseBoardTab("delivered")).toBe("received");
  });

  it("searchParams ที่เป็น array ใช้ค่าแรก", () => {
    expect(parseBoardTab(["done", "delivering"])).toBe("done");
    expect(parseBoardTab([])).toBe("received");
  });
});

describe("groupBoardOrders", () => {  it("แยกตามสถานะและเรียงเก่าสุดก่อน", () => {
    const orders = [
      { id: "b", status: "delivering", createdAt: "2026-12-11T03:00:00.000Z" },
      { id: "a", status: "received", createdAt: "2026-12-11T04:00:00.000Z" },
      { id: "c", status: "received", createdAt: "2026-12-11T02:00:00.000Z" },
      { id: "d", status: "delivered", createdAt: "2026-12-11T01:00:00.000Z" },
    ];

    const grouped = groupBoardOrders(orders);

    expect(grouped.received.map((order) => order.id)).toEqual(["c", "a"]);
    expect(grouped.delivering.map((order) => order.id)).toEqual(["b"]);
  });

  it("ไม่ทิ้งใบที่สถานะไม่รู้จัก แต่ก็ไม่ยัดเข้า section ไหน", () => {
    const grouped = groupBoardOrders([
      { id: "x", status: "received", createdAt: "2026-12-11T04:00:00.000Z" },
      { id: "y", status: "mystery", createdAt: "2026-12-11T04:00:00.000Z" },
    ]);

    expect(grouped.received).toHaveLength(1);
    expect(grouped.delivering).toHaveLength(0);
  });
});
