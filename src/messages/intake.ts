import type { LineWebhookEvent } from "@/src/line/events";

export type RecordIncomingInput = {
  webhookEventId: string;
  eventType: string;
  /** บัญชี LINE ที่ส่งข้อความเข้า OA ของร้าน (v1: บัญชีของร้านเอง) */
  senderLineUserId: string;
  body: string;
  sentAt: Date;
};

export type RecordIncomingResult = {
  status: "recorded" | "duplicate";
  messageId: string | null;
};

export interface MessageStore {
  recordIncoming(input: RecordIncomingInput): Promise<RecordIncomingResult>;
}

export type IntakeDeps = {
  store: MessageStore;
};

export type IntakeOutcome = "recorded" | "duplicate" | "ignored";

/**
 * แปลง event ของ LINE หนึ่งอันเป็นข้อความในฐานข้อมูล
 *
 * รับเฉพาะข้อความตัวอักษร เพราะระบบนี้เก็บ "ข้อความที่ร้านส่งต่อ" เพื่อให้ร้านอ่าน
 * event อื่น (follow, sticker, รูป) ถูกเพิกเฉยโดยไม่เขียนอะไรลงฐานข้อมูล
 *
 * ไม่มีการเรียก LINE ขาออกเลย (ADR-0002, ADR-0006) จึงไม่ต้องมี channel access token
 * และไม่ต้องดึงโปรไฟล์ผู้ส่ง — เก็บเฉพาะ LINE id ไว้บนแถวข้อความ
 */
export async function intakeEvent(
  event: LineWebhookEvent,
  deps: IntakeDeps,
): Promise<IntakeOutcome> {
  if (event.type !== "message") return "ignored";
  if (event.message?.type !== "text") return "ignored";

  const senderLineUserId = event.source?.userId;
  const body = event.message.text;
  const webhookEventId = event.webhookEventId;

  if (!senderLineUserId || !body || !webhookEventId) return "ignored";

  const sentAt = new Date(event.timestamp);
  if (Number.isNaN(sentAt.getTime())) return "ignored";

  const result = await deps.store.recordIncoming({
    webhookEventId,
    eventType: event.type,
    senderLineUserId,
    body,
    sentAt,
  });

  return result.status;
}
