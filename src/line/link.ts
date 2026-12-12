/**
 * คำสั่งผูก LINE กับบัญชี Staff
 *
 * รหัส 6 หลักถูกสร้างบนเว็บ อายุ 10 นาที ใช้ครั้งเดียว และรหัสเก่าที่ไม่ใช้
 * ถูกยกเลิกเมื่อออกใหม่ ฐานข้อมูลเก็บเฉพาะ HMAC-SHA256 ของรหัสพร้อม pepper
 * (ไม่เก็บรหัสจริง) จึงใช้ Web Crypto เพื่อให้รันได้ทั้ง Node และ Workers
 */

const encoder = new TextEncoder();

/** ต่อท้ายรหัสก่อน HMAC เพื่อไม่ให้ hash นี้ถูกใช้ปนกับ HMAC เรื่องอื่น */
const HASH_DOMAIN = "watt-cafe-line-link:v1:";

/** รหัสผูกต้องเป็นตัวเลข 6 หลักโดยมีช่องว่างอย่างน้อยหนึ่งตัวหลังคำว่า ผูก */
const LINK_COMMAND_PATTERN = /^ผูก\s+(\d{6})$/u;

export function parseLinkCommand(text: string): string | null {
  const match = LINK_COMMAND_PATTERN.exec(text.trim());
  return match ? match[1] : null;
}

/**
 * สุ่มรหัส 6 หลักแบบสม่ำเสมอ
 *
 * ตัดค่าที่เกินขอบของ 1,000,000 ก่อนแล้วค่อย modulo เพื่อไม่ให้เลขต้นช่วง
 * ได้โอกาสมากกว่าเลขท้ายช่วง (modulo bias)
 */
export function generateLinkCode(): string {
  const space = 1_000_000;
  const limit = Math.floor(0x1_0000_0000 / space) * space;
  const buffer = new Uint32Array(1);

  let value: number;
  do {
    crypto.getRandomValues(buffer);
    value = buffer[0];
  } while (value >= limit);

  return String(value % space).padStart(6, "0");
}

/** HMAC-SHA256(pepper, domain + code) เป็น hex 64 ตัว */
export async function hashLinkCode(
  pepper: string,
  code: string,
): Promise<string> {
  const key = await crypto.subtle.importKey(
    "raw",
    encoder.encode(pepper),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"],
  );

  const signature = await crypto.subtle.sign(
    "HMAC",
    key,
    encoder.encode(`${HASH_DOMAIN}${code}`),
  );

  return [...new Uint8Array(signature)]
    .map((byte) => byte.toString(16).padStart(2, "0"))
    .join("");
}

export type LinkRedeemOutcome =
  | "ok"
  | "code_not_found"
  | "code_expired"
  | "code_used"
  | "already_linked"
  | "user_already_linked"
  | "user_inactive"
  | "rate_limited"
  /** LINE ส่ง event เดิมมาอีก ระบบไม่ทำอะไรซ้ำและไม่ตอบ */
  | "duplicate";

export type LinkRedeemResult = {
  outcome: LinkRedeemOutcome;
  /** ชื่อบัญชี Staff ที่ผูกหรือพยายามผูก ใช้ในข้อความยืนยัน */
  displayName: string | null;
};

/**
 * ข้อความตอบกลับสั้น ๆ สำหรับคำสั่งผูก
 *
 * ตอบผ่าน reply token เท่านั้น ไม่มี push และไม่มีข้อความอื่นตามมา
 */
export function linkReplyText(result: LinkRedeemResult): string {
  switch (result.outcome) {
    case "ok":
      return `ผูก LINE นี้กับบัญชี ${result.displayName ?? "ของร้าน"} แล้ว ส่งข้อความสั่งซื้อได้เลย`;
    case "code_not_found":
      return "รหัสไม่ถูกต้อง สร้างรหัสใหม่จากหน้าเว็บ";
    case "code_expired":
      return "รหัสหมดอายุแล้ว สร้างรหัสใหม่จากหน้าเว็บ";
    case "code_used":
      return "รหัสนี้ถูกใช้แล้ว สร้างรหัสใหม่จากหน้าเว็บ";
    case "already_linked":
      return "LINE นี้ผูกกับบัญชีอยู่แล้ว ถ้าจะเปลี่ยนบัญชีให้ Super Admin ยกเลิกการเชื่อมก่อน";
    case "user_already_linked":
      return "บัญชีนี้ผูก LINE อื่นไว้แล้ว ถ้าจะเปลี่ยนให้ Super Admin ยกเลิกการเชื่อมก่อน";
    case "user_inactive":
      return "บัญชีนี้ใช้งานไม่ได้ ติดต่อ Super Admin";
    case "rate_limited":
      return "ลองหลายครั้งเกินไป รอ 10 นาทีแล้วลองใหม่";
    case "duplicate":
      // handler ข้าม event ซ้ำก่อนถึงจุดตอบกลับ จึงไม่ควรถูกเรียกด้วยค่านี้
      return "";
  }
}
