import type { SupabaseClient } from "@supabase/supabase-js";

export type BoardMessage = {
  id: string;
  body: string;
  sentAt: string;
  receivedAt: string;
  senderLineUserId: string;
};

type MessageRow = {
  id: string;
  body: string;
  sent_at: string;
  received_at: string;
  sender_line_user_id: string;
};

/**
 * ข้อความล่าสุดสำหรับกระดาน
 *
 * เรียงตามเวลาที่ระบบได้รับ ไม่ใช่เวลาที่ LINE ส่ง เพราะ LINE ไม่รับประกันลำดับ
 * ของ webhook ที่ส่งซ้ำ
 *
 * ไม่ join ตาราง customers เพราะ v1 ไม่มีตัวตนลูกค้า (ADR-0006)
 * ผู้ส่งคือบัญชี LINE ที่ส่งเข้า OA ของร้าน
 */
export async function listRecentMessages(
  client: SupabaseClient,
  limit = 50,
): Promise<BoardMessage[]> {
  const { data, error } = await client
    .from("messages")
    .select("id, body, sent_at, received_at, sender_line_user_id")
    .order("received_at", { ascending: false })
    .limit(limit);

  if (error) throw error;

  const rows = (data ?? []) as unknown as MessageRow[];

  return rows.map((row) => ({
    id: row.id,
    body: row.body,
    sentAt: row.sent_at,
    receivedAt: row.received_at,
    senderLineUserId: row.sender_line_user_id,
  }));
}
