/**
 * สัญญา postback data ระหว่างปุ่มบน Flex/Rich Menu กับ webhook handler
 *
 * เก็บเป็น query string สั้น ๆ เพราะ LINE จำกัดขนาด data และอ่านด้วยตาได้
 * การ์ดที่สร้างจากข้อมูลเก่าจะพา version เดิมมาด้วย จึงตรวจ version ที่ฐานข้อมูล
 * อีกชั้นเพื่อไม่ให้การ์ดเก่าเปลี่ยนสถานะซ้ำ (ticket 10)
 */

export type OrderListStatus = "received" | "delivering";

export type OrderPostback =
  | { kind: "list"; status: OrderListStatus }
  | {
      kind: "transition";
      status: "delivering" | "delivered";
      orderId: string;
      version: number;
    };

const UUID_PATTERN =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export function buildOrderTransitionData(input: {
  action: "deliver" | "delivered";
  orderId: string;
  version: number;
}): string {
  return `action=${input.action}&orderId=${input.orderId}&version=${input.version}`;
}

export function buildOrderListData(status: OrderListStatus): string {
  return `action=list-${status}`;
}

/**
 * อ่าน postback data ที่ระบบรู้จัก
 *
 * คืน null เมื่อข้อมูลไม่ครบ ผิดรูป หรือเป็น action ที่ยังไม่รองรับ
 * ผู้เรียกต้องแจ้งผู้ใช้แทนการเงียบ เพราะผู้ใช้เพิ่งกดปุ่มไป
 */
export function parseOrderPostback(data: string | undefined): OrderPostback | null {
  if (!data) return null;

  const params = new URLSearchParams(data);
  const action = params.get("action");

  if (action === "list-received") {
    return { kind: "list", status: "received" };
  }

  if (action === "list-delivering") {
    return { kind: "list", status: "delivering" };
  }

  if (action !== "deliver" && action !== "delivered") {
    return null;
  }

  const orderId = params.get("orderId") ?? "";
  if (!UUID_PATTERN.test(orderId)) return null;

  const versionText = params.get("version") ?? "";
  if (!/^\d+$/.test(versionText)) return null;

  const version = Number(versionText);
  if (!Number.isSafeInteger(version) || version < 1) return null;

  return {
    kind: "transition",
    status: action === "deliver" ? "delivering" : "delivered",
    orderId,
    version,
  };
}
