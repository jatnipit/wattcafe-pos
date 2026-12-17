import { after } from "next/server";

import {
  findLinkedStaff,
  redeemLineLinkCode,
} from "@/src/auth/line-links";
import { createServiceClient } from "@/src/db/supabase";
import { createSupabaseMessageStore } from "@/src/db/supabase-store";
import { optionalEnv, requireEnv } from "@/src/env";
import { createLineReplyClient } from "@/src/line/client";
import { runIntakeAutoReply } from "@/src/line/intake-auto-reply";
import { hashLinkCode } from "@/src/line/link";
import { createWebhookHandler } from "@/src/line/webhook-handler";
import { loadMatchDictionary } from "@/src/matching/dictionary";
import { runDailyPurge } from "@/src/orders/purge";
import {
  listDeliveringOrdersForLine,
  listReceivedOrdersForLine,
} from "@/src/orders/received-orders";
import { transitionOrder } from "@/src/orders/service";

/**
 * POST /api/line/webhook
 *
 * สร้าง dependency ตอนรับคำขอ ไม่ใช่ตอน import เพื่อให้ build ไม่ต้องมี env
 * และเพื่อให้คำขอแรกหลัง deploy ยังอ่านค่าใหม่ได้
 *
 * ขาออกมีเฉพาะ reply token ของคำสั่งผูก LINE คำสั่งรายการออเดอร์ และลิสต์
 * ออเดอร์อัตโนมัติหลังหน้าต่าง intake ปิด (ADR-0009) ไม่มีการ push/multicast/broadcast
 *
 * งานปิดหน้าต่างและตอบลิสต์ถูกตั้งเป็น after() จึงไม่ทำให้ webhook ช้า
 * และ reply token ถูกถือไว้ในหน่วยความจำของ request นี้เท่านั้น
 */
export async function POST(request: Request): Promise<Response> {
  try {
    const client = createServiceClient();
    const store = createSupabaseMessageStore(client);
    const appBaseUrl = requireEnv("APP_BASE_URL");
    const replyClient = createLineReplyClient({
      accessToken: requireEnv("LINE_CHANNEL_ACCESS_TOKEN"),
      // ตั้งได้เฉพาะเครื่องเพื่อชี้ไป stub; production ไม่ตั้งค่านี้
      baseUrl: optionalEnv("LINE_API_BASE_URL"),
    });
    const pepper = requireEnv("LINE_LINK_CODE_PEPPER");

    const handler = createWebhookHandler({
      channelSecret: requireEnv("LINE_CHANNEL_SECRET"),
      store,
      loadDictionary: () => loadMatchDictionary(client),
      findLinkedStaff: (lineUserId) => findLinkedStaff(client, lineUserId),
      hashLinkCode: (code) => hashLinkCode(pepper, code),
      redeemLinkCode: (input) => redeemLineLinkCode(client, input),
      reply: (input) => replyClient.reply(input),
      loadOrders: (status) =>
        status === "received"
          ? listReceivedOrdersForLine(client)
          : listDeliveringOrdersForLine(client),
      transitionOrder: async (input) => {
        await transitionOrder(
          client,
          input.orderId,
          { version: input.version, status: input.status },
          input.actor,
        );
      },
      appBaseUrl,
      runPurge: () => runDailyPurge(client),
      scheduleIntakeReply: (targets) => {
        try {
          // ต้องเรียก after() ใน request scope ก่อนตอบ response
          after(() =>
            runIntakeAutoReply(targets, {
              finalizeIntake: (orderId) => store.finalizeIntake({ orderId }),
              claimIntakeReply: (orderId) => store.claimIntakeReply(orderId),
              loadReceivedOrders: () => listReceivedOrdersForLine(client),
              reply: (input) => replyClient.reply(input),
              showLoading: (input) => replyClient.startLoading(input),
              appBaseUrl,
            }),
          );
        } catch (error) {
          // เทสต์เรียก POST ตรง ๆ นอก request scope ของ Next.js
          if (process.env.NODE_ENV !== "test") {
            console.error("could not schedule intake auto-reply", error);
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
