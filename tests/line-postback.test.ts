import { describe, expect, it } from "vitest";

import {
  buildOrderListData,
  buildOrderTransitionData,
  parseOrderPostback,
} from "@/src/line/postback";

const ORDER_ID = "11111111-1111-4111-8111-111111111111";

describe("postback data ของปุ่มออเดอร์", () => {
  it("สร้างและอ่าน action พร้อมส่งได้ครบ", () => {
    const data = buildOrderTransitionData({
      action: "deliver",
      orderId: ORDER_ID,
      version: 3,
    });

    expect(data).toBe(`action=deliver&orderId=${ORDER_ID}&version=3`);
    expect(parseOrderPostback(data)).toEqual({
      kind: "transition",
      status: "delivering",
      orderId: ORDER_ID,
      version: 3,
    });
  });

  it("ส่งสำเร็จแปลงเป็นสถานะ Delivered", () => {
    const data = buildOrderTransitionData({
      action: "delivered",
      orderId: ORDER_ID,
      version: 7,
    });

    expect(parseOrderPostback(data)).toEqual({
      kind: "transition",
      status: "delivered",
      orderId: ORDER_ID,
      version: 7,
    });
  });

  it("ลิสต์สองแท็บมี action ของตัวเอง", () => {
    expect(parseOrderPostback(buildOrderListData("received"))).toEqual({
      kind: "list",
      status: "received",
    });
    expect(parseOrderPostback(buildOrderListData("delivering"))).toEqual({
      kind: "list",
      status: "delivering",
    });
  });

  it("ปฏิเสธข้อมูลที่ขาด หาย หรือผิดรูป", () => {
    expect(parseOrderPostback(undefined)).toBeNull();
    expect(parseOrderPostback("")).toBeNull();
    expect(parseOrderPostback("action=deliver")).toBeNull();
    expect(parseOrderPostback("action=deliver&orderId=o1&version=1")).toBeNull();
    expect(
      parseOrderPostback(`action=deliver&orderId=${ORDER_ID}&version=0`),
    ).toBeNull();
    expect(
      parseOrderPostback(`action=deliver&orderId=${ORDER_ID}&version=1.5`),
    ).toBeNull();
    expect(parseOrderPostback("action=cancel")).toBeNull();
  });
});
