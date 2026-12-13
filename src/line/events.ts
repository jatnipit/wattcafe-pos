/**
 * รูปร่างของ LINE webhook ที่ระบบใช้จริง
 *
 * ไม่พึ่ง type จาก SDK เพราะ LINE เพิ่ม field ใหม่ได้ตลอด และเราไม่ต้องการ
 * ให้ type ที่เข้มเกินจริงทำให้ข้อมูลที่ถูกต้องถูกทิ้ง
 */

export type LineWebhookEvent = {
  type: string;
  webhookEventId: string;
  timestamp: number;
  source?: {
    type?: string;
    userId?: string;
  };
  /**
   * ใช้ตอบกลับได้ครั้งเดียวและมีอายุสั้น
   *
   * มีเฉพาะ event ที่ LINE เปิดช่องให้ตอบ ระบบไม่เก็บค่านี้ลงฐานข้อมูล
   * แต่ตัวปิดหน้าต่าง intake ถือไว้ในหน่วยความจำจนส่งลิสต์ออเดอร์อัตโนมัติ
   * และไม่ push แทนเมื่อใช้ไม่ได้ (ADR-0009)
   */
  replyToken?: string;
  message?: {
    type?: string;
    id?: string;
    text?: string;
  };
  /** มีเฉพาะ event ที่ผู้ใช้กดปุ่ม (Flex/Rich Menu) */
  postback?: {
    data?: string;
  };
};

export type LineWebhookPayload = {
  destination?: string;
  events: LineWebhookEvent[];
};

export function parseWebhookPayload(rawBody: string): LineWebhookPayload {
  const parsed: unknown = JSON.parse(rawBody);

  if (typeof parsed !== "object" || parsed === null) {
    return { events: [] };
  }

  const events = (parsed as { events?: unknown }).events;
  if (!Array.isArray(events)) {
    return { events: [] };
  }

  return {
    destination: (parsed as { destination?: string }).destination,
    events: events as LineWebhookEvent[],
  };
}
