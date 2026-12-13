import type { LineMessage } from "@/src/line/client";

export type LineReplyFn = (input: {
  replyToken: string;
  messages: LineMessage[];
}) => Promise<void>;

/**
 * ตอบกลับด้วย reply token โดยไม่ทำให้ handler ล้มเมื่อ token ใช้ไม่ได้
 *
 * ห้ามเปลี่ยนไป push แทน (ADR-0009) จึงบันทึก log แล้วจบ
 */
export async function replySafely(
  reply: LineReplyFn,
  label: string,
  replyToken: string | undefined,
  messages: LineMessage[],
): Promise<void> {
  if (!replyToken) return;

  try {
    await reply({ replyToken, messages });
  } catch (error) {
    if (process.env.NODE_ENV !== "test") {
      console.error(label, error);
    }
  }
}
