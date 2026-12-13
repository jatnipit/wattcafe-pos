import type { LineMessage, LineReplyInput } from "@/src/line/client";
import {
  buildReceivedOrdersMessage,
  type ReceivedOrderCard,
} from "@/src/line/received-orders";
import type { FinalizeIntakeResult } from "@/src/messages/intake";

/** หน้าต่างรวมข้อความของออเดอร์เดียว (ตรงกับฐานข้อมูล) */
const INTAKE_WINDOW_MS = 10_000;
/** เผื่อเวลาฐานข้อมูลคลาดไปเล็กน้อยก่อนปิดหน้าต่าง */
export const FINALIZE_DELAY_MS = INTAKE_WINDOW_MS + 250;
/** ถ้าฐานข้อมูลยังไม่ครบหน้าต่างให้ลองอีกครั้ง */
export const FINALIZE_RETRY_MS = 1_000;

/**
 * ใบที่ต้องปิดหน้าต่าง intake พร้อม reply token ของข้อความล่าสุดที่ต่อเข้าใบนั้น
 *
 * token ไม่ถูกเก็บลงฐานข้อมูล: ตัวจบงานถือไว้ในหน่วยความจำจนส่งเสร็จ
 * (ADR-0009) ถ้าไม่มี token ระบบยังปิดหน้าต่างให้ fallback แต่จะไม่ตอบ
 */
export type IntakeReplyTarget = {
  orderId: string;
  replyToken?: string;
};

export type IntakeAutoReplyDeps = {
  finalizeIntake: (orderId: string) => Promise<FinalizeIntakeResult>;
  /** จองสิทธิ์ตอบหนึ่งครั้งต่อใบ คืน false ถ้ามี job อื่นตอบไปแล้ว */
  claimIntakeReply: (orderId: string) => Promise<boolean>;
  loadReceivedOrders: () => Promise<ReceivedOrderCard[]>;
  reply: (input: LineReplyInput) => Promise<void>;
  appBaseUrl: string;
  /** ใช้ในเทสต์หรือเก็บ log แทน console.error ได้ */
  onError?: (label: string, error: unknown) => void;
};

function wait(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

type Finalize = (orderId: string) => Promise<FinalizeIntakeResult>;

/**
 * ปิดหน้าต่างของใบหนึ่ง พร้อมลองซ้ำหนึ่งครั้งถ้าฐานข้อมูลยังไม่ครบหน้าต่าง
 *
 * คืน null เมื่อล้มเหลวหรือยังปิดไม่ได้ ใบนั้นจะถูกข้ามโดยไม่ตอบ
 */
async function finalizeWithRetry(
  orderId: string,
  finalizeIntake: Finalize,
  onError: (label: string, error: unknown) => void,
): Promise<FinalizeIntakeResult | null> {
  for (let attempt = 0; attempt < 2; attempt += 1) {
    try {
      const result = await finalizeIntake(orderId);
      if (result.outcome !== "not_due") return result;
    } catch (error) {
      onError("line intake finalize failed", error);
      return null;
    }

    if (attempt === 0) await wait(FINALIZE_RETRY_MS);
  }

  return null;
}

/**
 * ปิดหน้าต่าง intake ของแต่ละใบ แล้วตอบลิสต์ออเดอร์ด้วย reply token ครั้งเดียว
 *
 * ปิดหน้าต่างทุกใบในชุดก่อนสร้างลิสต์ใบแรก เพื่อไม่ให้ลิสต์ที่ส่งออกไปขาด
 * รายการ fallback ของใบอื่นที่มาพร้อมกัน จากนั้นจึงจองสิทธิ์ตอบผ่านฐานข้อมูล
 * ซึ่งกันการตอบซ้ำเมื่อ burst หลายข้อความทำให้มีหลาย job ของใบเดียวกัน
 *
 * ห้าม push แทนเมื่อ token ใช้ไม่ได้ (ADR-0009): บันทึก log แล้วจบ
 * ฟังก์ชันนี้ต้องไม่ throw ออกไป เพราะเรียกใน after() หลังตอบ LINE 200 แล้ว
 */
export async function runIntakeAutoReply(
  targets: IntakeReplyTarget[],
  deps: IntakeAutoReplyDeps,
): Promise<void> {
  if (targets.length === 0) return;

  const onError =
    deps.onError ??
    ((label: string, error: unknown) => console.error(label, error));

  await wait(FINALIZE_DELAY_MS);

  const ready: IntakeReplyTarget[] = [];

  for (const target of targets) {
    const result = await finalizeWithRetry(
      target.orderId,
      deps.finalizeIntake,
      onError,
    );

    if (result?.outcome === "ok" || result?.outcome === "already_finalized") {
      ready.push(target);
    }
  }

  for (const target of ready) {
    if (!target.replyToken) continue;

    let claimed: boolean;
    try {
      claimed = await deps.claimIntakeReply(target.orderId);
    } catch (error) {
      onError("line intake reply claim failed", error);
      continue;
    }

    if (!claimed) continue;

    try {
      const orders = await deps.loadReceivedOrders();
      const message: LineMessage = buildReceivedOrdersMessage({
        orders,
        appBaseUrl: deps.appBaseUrl,
      });

      await deps.reply({
        replyToken: target.replyToken,
        messages: [message],
      });
    } catch (error) {
      onError("line intake auto-reply failed", error);
    }
  }
}
