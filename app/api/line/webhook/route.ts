import { after } from "next/server";
import type { SupabaseClient } from "@supabase/supabase-js";

import {
  findLinkedStaff,
  redeemLineLinkCode,
} from "@/src/auth/line-links";
import { createServiceClient } from "@/src/db/supabase";
import { createSupabaseMessageStore } from "@/src/db/supabase-store";
import { optionalEnv, requireEnv } from "@/src/env";
import { createLineReplyClient } from "@/src/line/client";
import { hashLinkCode } from "@/src/line/link";
import { createWebhookHandler } from "@/src/line/webhook-handler";
import { loadMatchDictionary } from "@/src/matching/dictionary";
import { runDailyPurge } from "@/src/orders/purge";
import { listReceivedOrdersForLine } from "@/src/orders/received-orders";

/** รอให้หน้าต่างรวมข้อความ 10 วินาทีปิดก่อนเติมรายการ fallback */
const INTAKE_WINDOW_MS = 10_000;
const FINALIZE_DELAY_MS = INTAKE_WINDOW_MS + 250;
/** เผื่อเวลาฐานข้อมูลคลาดไปเล็กน้อย ถ้ายังไม่ครบหน้าต่างให้ลองอีกครั้ง */
const FINALIZE_RETRY_MS = 1_000;

function wait(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

/**
 * ปิดหน้าต่าง intake ของแต่ละใบหลังตอบ LINE ไปแล้ว
 *
 * ถ้าใบยังไม่ครบหน้าต่าง (ไม่ควรเกิด เพราะเรารอเกิน 10 วินาทีแล้ว)
 * จะลองซ้ำหนึ่งครั้ง ข้อความถัดไปของใบเดียวกันจะตั้งเวลาใหม่เอง
 */
async function finalizeIntakeLater(
  client: SupabaseClient,
  orderIds: string[],
): Promise<void> {
  await wait(FINALIZE_DELAY_MS);

  const store = createSupabaseMessageStore(client);

  for (const orderId of orderIds) {
    try {
      let result = await store.finalizeIntake({ orderId });

      if (result.outcome === "not_due") {
        await wait(FINALIZE_RETRY_MS);
        result = await store.finalizeIntake({ orderId });
      }
    } catch (error) {
      // ข้อความถูกบันทึกและตอบ LINE แล้ว การปิดหน้าต่างพลาดต้องไม่ทำให้ webhook ล้ม
      console.error("intake finalize failed", error);
    }
  }
}

/**
 * POST /api/line/webhook
 *
 * สร้าง dependency ตอนรับคำขอ ไม่ใช่ตอน import เพื่อให้ build ไม่ต้องมี env
 * และเพื่อให้คำขอแรกหลัง deploy ยังอ่านค่าใหม่ได้
 *
 * ขาออกมีเฉพาะ reply token ของคำสั่งผูก LINE และคำสั่งรายการออเดอร์ (ADR-0009)
 * ไม่มีการ push/multicast/broadcast
 */
export async function POST(request: Request): Promise<Response> {
  try {
    const client = createServiceClient();
    const replyClient = createLineReplyClient({
      accessToken: requireEnv("LINE_CHANNEL_ACCESS_TOKEN"),
      // ตั้งได้เฉพาะเครื่องเพื่อชี้ไป stub; production ไม่ตั้งค่านี้
      baseUrl: optionalEnv("LINE_API_BASE_URL"),
    });
    const pepper = requireEnv("LINE_LINK_CODE_PEPPER");

    const handler = createWebhookHandler({
      channelSecret: requireEnv("LINE_CHANNEL_SECRET"),
      store: createSupabaseMessageStore(client),
      loadDictionary: () => loadMatchDictionary(client),
      findLinkedStaff: (lineUserId) => findLinkedStaff(client, lineUserId),
      hashLinkCode: (code) => hashLinkCode(pepper, code),
      redeemLinkCode: (input) => redeemLineLinkCode(client, input),
      reply: (input) => replyClient.reply(input),
      loadReceivedOrders: () => listReceivedOrdersForLine(client),
      appBaseUrl: requireEnv("APP_BASE_URL"),
      runPurge: () => runDailyPurge(client),
      scheduleIntakeFinalize: (orderIds) => {
        try {
          // ต้องเรียก after() ใน request scope ก่อนตอบ response
          after(() => finalizeIntakeLater(client, orderIds));
        } catch (error) {
          // เทสต์เรียก POST ตรง ๆ นอก request scope ของ Next.js
          if (process.env.NODE_ENV !== "test") {
            console.error("could not schedule intake finalize", error);
          }
        }
      },
    });

    return await handler(request);
  } catch (error) {
    console.error("line webhook setup failed", error);
    return Response.json({ error: "not configured" }, { status: 500 });
  }
}
