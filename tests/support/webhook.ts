import type { LinkedStaff } from "@/src/auth/line-links";
import {
  createWebhookHandler,
  type WebhookHandlerDeps,
} from "@/src/line/webhook-handler";

/**
 * Staff สมมติที่ผูก LINE แล้ว
 *
 * เทสต์ส่วนใหญ่สนใจออเดอร์ ไม่ได้สนใจขั้นตอนผูกบัญชี จึงให้ผู้ส่งทุกคน
 * เป็น Staff ที่ผูกแล้วโดยค่าเริ่มต้น ส่วนเทสต์ของ ticket 06 ส่ง override
 * `findLinkedStaff` เองเพื่อจำลองผู้ส่งที่ไม่ผูก
 */
export const TEST_LINKED_STAFF: LinkedStaff = {
  userId: "00000000-0000-4000-8000-000000000001",
  displayName: "พนักงานทดสอบ",
  role: "staff",
};

type RequiredDeps = Pick<
  WebhookHandlerDeps,
  "channelSecret" | "store" | "loadDictionary"
>;

type OptionalDeps = Partial<Omit<WebhookHandlerDeps, keyof RequiredDeps>>;

/**
 * สร้าง webhook handler สำหรับเทสต์พร้อม dependency ของการผูก LINE
 *
 * คำสั่งผูกจะได้ `code_not_found` และไม่ตอบกลับโดยค่าเริ่มต้น เพื่อไม่ให้
 * เทสต์อื่นต้องรู้จัก pepper หรือ LINE API
 */
export function createTestWebhook(options: RequiredDeps & OptionalDeps) {
  return createWebhookHandler({
    findLinkedStaff: async () => TEST_LINKED_STAFF,
    hashLinkCode: async (code) => `test-hash:${code}`,
    redeemLinkCode: async () => ({
      outcome: "code_not_found",
      displayName: null,
    }),
    reply: async () => {},
    loadOrders: async () => [],
    transitionOrder: async () => {},
    appBaseUrl: "https://test.example",
    ...options,
  });
}
