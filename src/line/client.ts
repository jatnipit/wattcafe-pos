/**
 * ไคลเอนต์ LINE ขาออกแบบ reply-only
 *
 * ระบบนี้ตอบกลับได้เฉพาะด้วย reply token ของข้อความที่เพิ่งเข้ามา
 * ไม่มีฟังก์ชัน push, multicast หรือ broadcast อยู่ในโมดูลนี้โดยตั้งใจ
 * (ADR-0009) ถ้า reply token ใช้ไม่ได้ ต้องปล่อยให้ข้อความนั้นเงียบไป
 * ห้ามเปลี่ยนไป push แทน
 */

export type LineTextMessage = {
  type: "text";
  text: string;
};

export type LineFlexMessage = {
  type: "flex";
  altText: string;
  contents: Record<string, unknown>;
};

export type LineMessage = LineTextMessage | LineFlexMessage;

/** LINE รับได้สูงสุด 5 message objects ต่อการตอบหนึ่งครั้ง */
export const MAX_MESSAGES_PER_REPLY = 5;

export type LineReplyInput = {
  replyToken: string;
  messages: LineMessage[];
};

export type LineReplyClient = {
  reply(input: LineReplyInput): Promise<void>;
};

const REPLY_ENDPOINT = "https://api.line.me/v2/bot/message/reply";

export class LineReplyError extends Error {
  constructor(
    message: string,
    readonly status: number,
  ) {
    super(message);
    this.name = "LineReplyError";
  }
}

/**
 * @param fetch ใช้แทน fetch จริงในเทสต์ได้
 */
export function createLineReplyClient(options: {
  accessToken: string;
  fetch?: typeof fetch;
}): LineReplyClient {
  const doFetch = options.fetch ?? fetch;

  return {
    async reply({ replyToken, messages }: LineReplyInput) {
      if (!replyToken) {
        throw new LineReplyError("reply token ว่าง", 400);
      }

      if (messages.length === 0) {
        throw new LineReplyError("ไม่มีข้อความที่จะตอบ", 400);
      }

      if (messages.length > MAX_MESSAGES_PER_REPLY) {
        throw new LineReplyError(
          `ส่งได้สูงสุด ${MAX_MESSAGES_PER_REPLY} ข้อความต่อครั้ง`,
          400,
        );
      }

      const response = await doFetch(REPLY_ENDPOINT, {
        method: "POST",
        headers: {
          authorization: `Bearer ${options.accessToken}`,
          "content-type": "application/json",
        },
        body: JSON.stringify({ replyToken, messages }),
      });

      if (!response.ok) {
        // อ่าน body ไว้ช่วย debug แต่ไม่ใส่ token หรือ header ลงในข้อความ error
        const detail = await response.text().catch(() => "");
        throw new LineReplyError(
          `LINE reply failed (${response.status})${detail ? `: ${detail.slice(0, 200)}` : ""}`,
          response.status,
        );
      }
    },
  };
}
