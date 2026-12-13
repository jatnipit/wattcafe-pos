import type {
  LinkedStaff,
  RedeemLineLinkInput,
} from "@/src/auth/line-links";
import type { LineMessage } from "@/src/line/client";
import { parseWebhookPayload } from "@/src/line/events";
import type { IntakeReplyTarget } from "@/src/line/intake-auto-reply";
import {
  linkReplyText,
  parseLinkCommand,
  type LinkRedeemResult,
} from "@/src/line/link";
import {
  buildReceivedOrdersMessage,
  isReceivedOrdersCommand,
  type ReceivedOrderCard,
} from "@/src/line/received-orders";
import type { MatchDictionary } from "@/src/matching/types";
import type {
  IntakeDeps,
  IntakeOutcome,
  MessageStore,
} from "@/src/messages/intake";
import { intakeEvent } from "@/src/messages/intake";
import { verifySignature } from "@/src/line/signature";

export type WebhookHandlerDeps = {
  channelSecret: string;
  store: MessageStore;
  /** เรียกครั้งเดียวต่อ webhook หลังตรวจลายเซ็นแล้ว */
  loadDictionary: () => Promise<MatchDictionary>;
  /**
   * หา Staff ที่ผูก LINE นี้ไว้และยัง active
   *
   * คืน null = ผู้ส่งยังไม่ผูก (หรือถูกระงับ) ข้อความปกติจะถูกเพิกเฉยทั้งสองทาง
   */
  findLinkedStaff: (lineUserId: string) => Promise<LinkedStaff | null>;
  /** hash รหัสที่ผู้ส่งพิมพ์ด้วย pepper ตัวเดียวกับตอนออก */
  hashLinkCode: (code: string) => Promise<string>;
  /**
   * แลกรหัสผูกบัญชี
   *
   * ฐานข้อมูลบังคับรหัสใช้ครั้งเดียว อายุ 10 นาที หนึ่ง LINE ต่อบัญชี
   * จำกัดจำนวนครั้งที่ลอง และกัน webhook event ซ้ำ
   */
  redeemLinkCode: (
    input: RedeemLineLinkInput,
  ) => Promise<LinkRedeemResult>;
  /**
   * ตอบกลับด้วย reply token เท่านั้น ห้ามมี push แทนเมื่อ token ใช้ไม่ได้
   */
  reply: (input: {
    replyToken: string;
    messages: LineMessage[];
  }) => Promise<void>;
  /** ออเดอร์ Received สำหรับคำสั่ง `รายการออเดอร์` เรียงเก่าสุดก่อน */
  loadReceivedOrders: () => Promise<ReceivedOrderCard[]>;
  /** URL ฐานของเว็บ ใช้ทำลิงก์แก้ไข/เปิดกระดานใน Flex */
  appBaseUrl: string;
  /**
   * ตั้งเวลาปิดหน้าต่าง intake แล้วตอบลิสต์ออเดอร์ครั้งเดียวหลังตอบ LINE แล้ว
   *
   * ต้องเรียกหลังประมวลผลข้อความและไม่ทำให้ webhook ล้มถ้าตั้งเวลาไม่ได้
   * production ใช้ after() ของ Next.js เพื่อรอ ~10 วินาทีแล้ว finalize + ตอบ
   * reply token ไม่ถูกเก็บลงฐานข้อมูล: ฟังก์ชันนี้ส่ง token ต่อให้ตัวจบงาน
   */
  scheduleIntakeReply?: (
    targets: IntakeReplyTarget[],
  ) => void | Promise<void>;
  /**
   * รอบล้างข้อมูลรายวัน (ADR-0007)
   *
   * เรียกหลังประมวลผลข้อความสำเร็จและเมื่อมีข้อความเข้ามาจริงเท่านั้น
   * ฟังก์ชันฐานข้อมูลจะข้ามเองถ้าวันนี้ล้างไปแล้ว
   * ถ้าล้างล้มเหลว ต้องไม่ทำให้ webhook ล้ม เพราะข้อความถูกบันทึกแล้ว
   */
  runPurge?: () => Promise<unknown>;
};

export type WebhookSummary = {
  received: number;
  recorded: number;
  duplicate: number;
  ignored: number;
  /** คำสั่งผูกที่สำเร็จ */
  linked: number;
  /** คำสั่งผูกที่ถูกปฏิเสธ (รหัสผิด/หมดอายุ/ชนกัน/จำกัดครั้ง) */
  linkFailed: number;
  /** จำนวนคำสั่ง `รายการออเดอร์` ที่ตอบกลับแล้ว */
  listed: number;
  /** postback จากผู้ผูก (ปุ่มจริงจะทำงานใน ticket 10/11) */
  postback: number;
};

/**
 * ตอบกลับด้วย reply token โดยไม่ทำให้ webhook ล้มเมื่อ token ใช้ไม่ได้
 *
 * ห้ามเปลี่ยนไป push แทน (ADR-0009)
 */
async function replySafely(
  deps: WebhookHandlerDeps,
  label: string,
  replyToken: string | undefined,
  messages: LineMessage[],
): Promise<void> {
  if (!replyToken) return;

  try {
    await deps.reply({ replyToken, messages });
  } catch (error) {
    if (process.env.NODE_ENV !== "test") {
      console.error(label, error);
    }
  }
}

/**
 * สร้าง handler ของ POST /api/line/webhook
 *
 * สัญญากับ LINE:
 * - ลายเซ็นไม่ถูกต้อง -> 400 และไม่เขียนอะไรลงฐานข้อมูลเลย
 * - ผ่าน -> 200 ภายใน 2 วินาที
 * - ฐานข้อมูลล่ม -> 500 เพื่อให้ LINE ส่งซ้ำ (ถ้าเปิด webhook redelivery)
 *
 * ผู้ส่งที่ยังไม่ผูก LINE กับบัญชี Staff จะถูกเพิกเฉยทั้งสองทาง: ไม่บันทึก
 * ข้อความ ไม่สร้างออเดอร์ และไม่ตอบ (ADR-0009)
 */
export function createWebhookHandler(deps: WebhookHandlerDeps) {
  return async function POST(request: Request): Promise<Response> {
    // ต้องอ่าน raw body ก่อน parse เพื่อให้ตรวจลายเซ็นได้ตรงตามที่ LINE ส่งมา
    const rawBody = await request.text();

    const signatureValid = await verifySignature({
      channelSecret: deps.channelSecret,
      rawBody,
      signature: request.headers.get("x-line-signature"),
    });

    if (!signatureValid) {
      return Response.json(
        { error: "invalid signature" },
        { status: 400 },
      );
    }

    let payload;
    try {
      payload = parseWebhookPayload(rawBody);
    } catch {
      return Response.json({ error: "invalid payload" }, { status: 400 });
    }

    const summary: WebhookSummary = {
      received: payload.events.length,
      recorded: 0,
      duplicate: 0,
      ignored: 0,
      linked: 0,
      linkFailed: 0,
      listed: 0,
      postback: 0,
    };

    try {
      // คำขอตรวจสอบ webhook ของ LINE ไม่มี event จึงไม่ต้องอ่านพจนานุกรม
      if (payload.events.length > 0) {
        // คำสั่งผูกไม่ต้องใช้พจนานุกรม: โหลดเมื่อมีข้อความที่จะเข้าออเดอร์เท่านั้น
        let dictionaryPromise: Promise<MatchDictionary> | undefined;
        const loadDictionary = () =>
          (dictionaryPromise ??= deps.loadDictionary());

        // เก็บ reply token ล่าสุดของแต่ละใบไว้ในหน่วยความจำจนตัวจบงานส่ง
        // event ที่ไม่มี token ต้องไม่ทับ token เดิม: ใบนั้นจะไม่ได้ตอบทั้งที่ยังมีโอกาส
        const replyTargets = new Map<string, string | undefined>();

        for (const event of payload.events) {
          const senderLineUserId = event.source?.userId;
          const sourceType = event.source?.type;

          // เฉพาะแชต 1:1 กับ OA เท่านั้น: ข้อความจากกลุ่ม/ห้องถูกเพิกเฉย
          if (
            !senderLineUserId ||
            sourceType !== "user" ||
            !event.webhookEventId
          ) {
            summary.ignored += 1;
            continue;
          }

          if (event.type === "postback") {
            // ยังไม่มี action ของปุ่มจนถึง ticket 10/11: นับเฉพาะผู้ผูก
            // เพื่อให้ตัวจำลองยืนยันได้ว่า event ผ่าน gate เดียวกับของจริง
            const staff = await deps.findLinkedStaff(senderLineUserId);
            if (!staff) {
              summary.ignored += 1;
              continue;
            }

            summary.postback += 1;
            continue;
          }

          const body =
            event.type === "message" && event.message?.type === "text"
              ? event.message.text
              : undefined;

          if (!body) {
            summary.ignored += 1;
            continue;
          }

          const linkCode = parseLinkCommand(body);

          if (linkCode) {
            const result = await deps.redeemLinkCode({
              lineUserId: senderLineUserId,
              codeHash: await deps.hashLinkCode(linkCode),
              webhookEventId: event.webhookEventId,
            });

            // LINE ส่ง event เดิมมาอีก: ไม่ผูกซ้ำ ไม่ตอบ และไม่กินโควตาลอง
            if (result.outcome === "duplicate") {
              summary.duplicate += 1;
              continue;
            }

            if (result.outcome === "ok") {
              summary.linked += 1;
            } else {
              summary.linkFailed += 1;
            }

            // คำสั่งผูกต้องไม่กลายเป็นออเดอร์ ไม่ว่าจะสำเร็จหรือไม่
            await replySafely(
              deps,
              "line link reply failed",
              event.replyToken,
              [{ type: "text", text: linkReplyText(result) }],
            );

            continue;
          }

          const staff = await deps.findLinkedStaff(senderLineUserId);
          if (!staff) {
            // ผู้ส่งไม่ผูก: ไม่บันทึก ไม่สร้างออเดอร์ และไม่ตอบ
            summary.ignored += 1;
            continue;
          }

          if (isReceivedOrdersCommand(body)) {
            // คำสั่งต้องไม่ถูกบันทึกเป็นข้อความหรือสร้างออเดอร์
            const orders = await deps.loadReceivedOrders();
            summary.listed += 1;

            await replySafely(
              deps,
              "line received orders reply failed",
              event.replyToken,
              [
                buildReceivedOrdersMessage({
                  orders,
                  appBaseUrl: deps.appBaseUrl,
                }),
              ],
            );

            continue;
          }

          const intakeDeps: IntakeDeps = {
            store: deps.store,
            dictionary: await loadDictionary(),
          };
          const result = await intakeEvent(event, intakeDeps);
          const outcome: IntakeOutcome = result.outcome;
          summary[outcome] += 1;

          if (result.orderId) {
            const token = event.replyToken;
            // event ล่าสุดที่ไม่มี token ต้องไม่ลบ token เดิมที่ยังใช้ได้
            if (token || !replyTargets.has(result.orderId)) {
              replyTargets.set(result.orderId, token);
            }
          }
        }

        // มีข้อความเข้ามาจริง (ใหม่หรือซ้ำ) = ถึงคิวล้างของวันนี้ถ้ายังไม่เคยล้าง
        const sawMessage = summary.recorded + summary.duplicate > 0;

        if (sawMessage && deps.runPurge) {
          try {
            await deps.runPurge();
          } catch (error) {
            // ข้อความถูกบันทึกแล้ว การล้างพลาดไม่ควรทำให้ LINE ส่งซ้ำทั้งชุด
            console.error("daily purge failed", error);
          }
        }

        if (replyTargets.size > 0 && deps.scheduleIntakeReply) {
          try {
            await deps.scheduleIntakeReply(
              [...replyTargets].map(([orderId, replyToken]) => ({
                orderId,
                replyToken,
              })),
            );
          } catch (error) {
            // ข้อความถูกบันทึกแล้ว การตั้งเวลาปิดหน้าต่างพลาดไม่ควรทำให้ LINE ส่งซ้ำ
            if (process.env.NODE_ENV !== "test") {
              console.error("intake finalize scheduling failed", error);
            }
          }
        }
      }
    } catch (error) {
      console.error("line webhook failed", error);
      return Response.json({ error: "internal error" }, { status: 500 });
    }

    return Response.json(summary, { status: 200 });
  };
}
