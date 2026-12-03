import type { LineWebhookEvent } from "@/src/line/events";
import type {
  MatchDictionary,
  ProposedItem,
} from "@/src/matching/types";
import { suggestItems } from "@/src/matching/suggest-items";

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

export type AttachToDraftInput = {
  messageId: string;
  senderLineUserId: string;
  sentAt: Date;
  items: ProposedItem[];
};

export type AttachToDraftResult = {
  orderId: string;
  created: boolean;
};

export interface MessageStore {
  recordIncoming(input: RecordIncomingInput): Promise<RecordIncomingResult>;
  /**
   * ต่อข้อความเข้ากับ Draft Order ตามหน้าต่าง 10 วินาที
   *
   * ต้อง idempotent: เรียกซ้ำกับข้อความเดิมแล้วต้องไม่เพิ่มรายการซ้ำ
   * และต้องเติม draft ให้ข้อความที่เคยบันทึกไว้แต่ยังไม่ถูกผูกได้ (heal)
   */
  attachToDraft(input: AttachToDraftInput): Promise<AttachToDraftResult>;
}

export type IntakeDeps = {
  store: MessageStore;
  /** โหลดครั้งเดียวต่อ webhook แล้วใช้กับทุก event ในชุดเดียวกัน */
  dictionary: MatchDictionary;
};

export type IntakeOutcome = "recorded" | "duplicate" | "ignored";

/**
 * แปลง event ของ LINE หนึ่งอันเป็นข้อความในฐานข้อมูล
 *
 * รับเฉพาะข้อความตัวอักษร เพราะระบบนี้เก็บ "ข้อความที่ร้านส่งต่อ" เพื่อให้ร้านอ่าน
 * event อื่น (follow, sticker, รูป) ถูกเพิกเฉยโดยไม่เขียนอะไรลงฐานข้อมูล
 *
 * ทุกข้อความตัวอักษรถูกต่อเข้า Draft Order เสมอ แม้จะจับเมนูไม่ได้ (ADR-0006)
 * การจับคำเป็นเพียงข้อเสนอราคาให้ร้านตรวจ ไม่ใช่การยืนยัน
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

  // event ซ้ำที่เคยบันทึกแล้วก็ยังต้องพยายามผูก draft
  // เพราะคำขอก่อนหน้าอาจล้มหลัง insert ข้อความแต่ก่อนต่อเข้าใบ
  if (result.messageId) {
    const { items } = suggestItems(deps.dictionary, body);

    await deps.store.attachToDraft({
      messageId: result.messageId,
      senderLineUserId,
      sentAt,
      items,
    });
  }

  return result.status;
}
