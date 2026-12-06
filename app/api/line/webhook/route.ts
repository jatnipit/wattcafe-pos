import { createServiceClient } from "@/src/db/supabase";
import { createSupabaseMessageStore } from "@/src/db/supabase-store";
import { requireEnv } from "@/src/env";
import { createWebhookHandler } from "@/src/line/webhook-handler";
import { loadMatchDictionary } from "@/src/matching/dictionary";
import { runDailyPurge } from "@/src/orders/purge";

/**
 * POST /api/line/webhook
 *
 * สร้าง dependency ตอนรับคำขอ ไม่ใช่ตอน import เพื่อให้ build ไม่ต้องมี env
 * และเพื่อให้คำขอแรกหลัง deploy ยังอ่านค่าใหม่ได้
 *
 * ใช้เฉพาะ `LINE_CHANNEL_SECRET` (ตรวจลายเซ็น) — ไม่มี LINE call ขาออก
 * จึงไม่ต้องใช้ `LINE_CHANNEL_ACCESS_TOKEN` (ADR-0006)
 */
export async function POST(request: Request): Promise<Response> {
  try {
    const client = createServiceClient();
    const handler = createWebhookHandler({
      channelSecret: requireEnv("LINE_CHANNEL_SECRET"),
      store: createSupabaseMessageStore(client),
      loadDictionary: () => loadMatchDictionary(client),
      runPurge: () => runDailyPurge(client),
    });

    return await handler(request);
  } catch (error) {
    console.error("line webhook setup failed", error);
    return Response.json({ error: "not configured" }, { status: 500 });
  }
}
