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

export type AttachToOrderInput = {
  messageId: string;
  senderLineUserId: string;
  sentAt: Date;
  items: ProposedItem[];
};

export type AttachToOrderResult = {
  orderId: string;
  created: boolean;
};

export type FinalizeIntakeInput = {
  orderId: string;
  /** ใช้ในเทสต์เพื่อจำลองเวลาที่หน้าต่างปิดแล้ว */
  at?: Date;
};

export type FinalizeIntakeResult = {
  outcome:
    | "ok"
    | "not_due"
    | "already_finalized"
    | "skipped"
    | "not_found";
  fallbackCreated: boolean;
};

export interface MessageStore {
  recordIncoming(input: RecordIncomingInput): Promise<RecordIncomingResult>;
  /**
   * ต่อข้อความเข้ากับ Received Order ตามหน้าต่าง 10 วินาที
   *
   * ต้อง idempotent: เรียกซ้ำกับข้อความเดิมแล้วต้องไม่เพิ่มรายการซ้ำ
   * และต้องเติมใบให้ข้อความที่เคยบันทึกไว้แต่ยังไม่ถูกผูกได้ (heal)
   */
  attachToOrder(input: AttachToOrderInput): Promise<AttachToOrderResult>;
  /**
   * ปิดหน้าต่างรับข้อความของใบหนึ่งใบ
   *
   * ใบที่ยังไม่มีรายการจริงจะได้รายการ fallback จากข้อความต้นฉบับ
   * เรียกซ้ำได้และต้องไม่เพิ่ม fallback ซ้ำ
   */
  finalizeIntake(input: FinalizeIntakeInput): Promise<FinalizeIntakeResult>;
  /**
   * จองสิทธิ์ตอบลิสต์อัตโนมัติของใบหนึ่งใบ
   *
   * ต้อง atomic: เรียกพร้อมกันหลายครั้งต้องสำเร็จครั้งเดียว และต้องสำเร็จ
   * หลัง finalize แล้วเท่านั้น ใบที่ถูกลบแล้วจองไม่ได้
   */
  claimIntakeReply(orderId: string): Promise<boolean>;
}

export type IntakeDeps = {
  store: MessageStore;
  /** โหลดครั้งเดียวต่อ webhook แล้วใช้กับทุก event ในชุดเดียวกัน */
  dictionary: MatchDictionary;
};

export type IntakeOutcome = "recorded" | "duplicate" | "ignored";

export type IntakeEventResult = {
  outcome: IntakeOutcome;
  /** ใบที่ข้อความนี้ถูกต่อเข้า ใช้ตั้งเวลาปิดหน้าต่าง intake */
  orderId: string | null;
};

/**
 * แปลง event ของ LINE หนึ่งอันเป็นข้อความในฐานข้อมูล
 *
 * รับเฉพาะข้อความตัวอักษร เพราะระบบนี้เก็บ "ข้อความที่ร้านส่งต่อ" เพื่อให้ร้านอ่าน
 * event อื่น (follow, sticker, รูป) ถูกเพิกเฉยโดยไม่เขียนอะไรลงฐานข้อมูล
 *
 * ทุกข้อความตัวอักษรถูกต่อเข้า Received Order ทันที แม้จะจับเมนูไม่ได้ (ADR-0010)
 * การจับคำเป็นเพียงข้อเสนอราคา ไม่มีการรอให้ร้านยืนยัน
 *
 * ฟังก์ชันนี้ไม่ตรวจว่าผู้ส่งผูกบัญชีหรือไม่ — webhook handler กรองผู้ส่งที่ไม่ผูก
 * ออกก่อน (ADR-0009) จึงไม่มีข้อความหรือออเดอร์จากผู้ส่งแปลกปลอม
 * ไม่มีการดึงโปรไฟล์ผู้ส่ง: เก็บเฉพาะ LINE id ไว้บนแถวข้อความ
 */
export async function intakeEvent(
  event: LineWebhookEvent,
  deps: IntakeDeps,
): Promise<IntakeEventResult> {
  if (event.type !== "message") {
    return { outcome: "ignored", orderId: null };
  }
  if (event.message?.type !== "text") {
    return { outcome: "ignored", orderId: null };
  }

  const senderLineUserId = event.source?.userId;
  const body = event.message.text;
  const webhookEventId = event.webhookEventId;

  if (!senderLineUserId || !body || !webhookEventId) {
    return { outcome: "ignored", orderId: null };
  }

  const sentAt = new Date(event.timestamp);
  if (Number.isNaN(sentAt.getTime())) {
    return { outcome: "ignored", orderId: null };
  }

  const result = await deps.store.recordIncoming({
    webhookEventId,
    eventType: event.type,
    senderLineUserId,
    body,
    sentAt,
  });

  // event ซ้ำที่เคยบันทึกแล้วก็ยังต้องพยายามผูกใบ
  // เพราะคำขอก่อนหน้าอาจล้มหลัง insert ข้อความแต่ก่อนต่อเข้าใบ
  if (!result.messageId) {
    return { outcome: result.status, orderId: null };
  }

  const { items } = suggestItems(deps.dictionary, body);

  const attached = await deps.store.attachToOrder({
    messageId: result.messageId,
    senderLineUserId,
    sentAt,
    items,
  });

  return { outcome: result.status, orderId: attached.orderId };
}
