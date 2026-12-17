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

/** LINE แสดง loading ได้ 5–60 วินาที และต้องเป็นผลคูณของ 5 */
export const MIN_LOADING_SECONDS = 5;
export const MAX_LOADING_SECONDS = 60;
export const LOADING_STEP_SECONDS = 5;

export type LineLoadingInput = {
  /** LINE userId ของผู้ใช้ในแชต 1:1 (ไม่ใช่ groupId/roomId) */
  chatId: string;
  /** ค่าเริ่มต้น 5 วินาที */
  loadingSeconds?: number;
};

export type LineReplyClient = {
  reply(input: LineReplyInput): Promise<void>;
  /**
   * แสดง loading indicator ในแชต 1:1 ระหว่างรอปิดหน้าต่าง intake
   *
   * ไม่ใช่ข้อความและไม่ใช่ push: LINE แสดงเองแล้วหายไปเมื่อบอทตอบ
   * ใช้ได้เฉพาะแชต 1:1 เท่านั้น (ADR-0009)
   */
  startLoading(input: LineLoadingInput): Promise<void>;
};

const OFFICIAL_BASE_URL = "https://api.line.me";

/** host ที่ถือว่าเป็น stub บนเครื่อง — ค่าอื่นต้องไม่ได้รับ access token */
const LOOPBACK_HOSTS = new Set(["localhost", "127.0.0.1", "[::1]"]);

/**
 * อนุญาต base URL เฉพาะ stub ที่อยู่บนเครื่อง
 *
 * `LINE_API_BASE_URL` เป็นค่าสำหรับพัฒนา ถ้าหลุดไปอยู่ใน hosted env
 * ต้องไม่ส่ง channel access token ไปยัง host ที่ไม่รู้จัก จึงตกกลับไป
 * ใช้ LINE จริงแทนการเชื่อมต่อปลายทางอื่น
 */
export function resolveLineBaseUrl(value: string | undefined): string {
  if (!value) return OFFICIAL_BASE_URL;

  let url: URL;
  try {
    url = new URL(value);
  } catch {
    console.warn("LINE_API_BASE_URL ไม่ใช่ URL ที่ถูกต้อง — ใช้ LINE จริงแทน");
    return OFFICIAL_BASE_URL;
  }

  if (!LOOPBACK_HOSTS.has(url.hostname)) {
    console.warn(
      "LINE_API_BASE_URL ต้องชี้ไป localhost เท่านั้น — ใช้ LINE จริงแทน",
    );
    return OFFICIAL_BASE_URL;
  }

  return value.replace(/\/+$/, "");
}

export class LineReplyError extends Error {
  constructor(
    message: string,
    readonly status: number,
  ) {
    super(message);
    this.name = "LineReplyError";
  }
}

export class LineLoadingError extends Error {
  constructor(
    message: string,
    readonly status: number,
  ) {
    super(message);
    this.name = "LineLoadingError";
  }
}

/**
 * @param fetch ใช้แทน fetch จริงในเทสต์ได้
 * @param baseUrl ใช้ชี้ไป LINE API stub บนเครื่องได้ (ค่าเริ่มต้นคือ LINE จริง)
 */
export function createLineReplyClient(options: {
  accessToken: string;
  fetch?: typeof fetch;
  baseUrl?: string;
}): LineReplyClient {
  const doFetch = options.fetch ?? fetch;
  const baseUrl = resolveLineBaseUrl(options.baseUrl);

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

      const response = await doFetch(`${baseUrl}/v2/bot/message/reply`, {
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

    async startLoading({ chatId, loadingSeconds = MIN_LOADING_SECONDS }) {
      if (!chatId) {
        throw new LineLoadingError("chatId ว่าง", 400);
      }

      if (
        !Number.isInteger(loadingSeconds) ||
        loadingSeconds < MIN_LOADING_SECONDS ||
        loadingSeconds > MAX_LOADING_SECONDS ||
        loadingSeconds % LOADING_STEP_SECONDS !== 0
      ) {
        throw new LineLoadingError(
          `loadingSeconds ต้องเป็น ${MIN_LOADING_SECONDS}–${MAX_LOADING_SECONDS} และหาร ${LOADING_STEP_SECONDS} ลงตัว`,
          400,
        );
      }

      const response = await doFetch(`${baseUrl}/v2/bot/chat/loading/start`, {
        method: "POST",
        headers: {
          authorization: `Bearer ${options.accessToken}`,
          "content-type": "application/json",
        },
        body: JSON.stringify({ chatId, loadingSeconds }),
      });

      if (!response.ok) {
        const detail = await response.text().catch(() => "");
        throw new LineLoadingError(
          `LINE loading failed (${response.status})${detail ? `: ${detail.slice(0, 200)}` : ""}`,
          response.status,
        );
      }
    },
  };
}
