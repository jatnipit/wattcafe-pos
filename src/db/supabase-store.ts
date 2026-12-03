import type { SupabaseClient } from "@supabase/supabase-js";

import type {
  AttachToDraftInput,
  AttachToDraftResult,
  MessageStore,
  RecordIncomingInput,
  RecordIncomingResult,
} from "@/src/messages/intake";

type RecordIncomingRow = {
  status: "recorded" | "duplicate";
  message_id: string | null;
};

type AttachToDraftRow = {
  order_id: string;
  created: boolean;
};

/**
 * ที่เก็บข้อความผ่าน PostgREST
 *
 * การกัน event ซ้ำและ insert ข้อความอยู่ในฟังก์ชันเดียวในฐานข้อมูล
 * (record_incoming_message) จึงสำเร็จหรือล้มเหลวพร้อมกัน ไม่มีทางเกิดข้อความครึ่งเดียว
 *
 * การต่อ draft ก็อยู่ในฟังก์ชันเดียว (attach_message_to_draft) พร้อม advisory lock
 * ต่อผู้ส่ง เพื่อไม่ให้ webhook ที่มาพร้อมกันสร้างใบซ้อน
 */
export function createSupabaseMessageStore(
  client: SupabaseClient,
): MessageStore {
  return {
    async recordIncoming(input: RecordIncomingInput) {
      const { data, error } = await client.rpc("record_incoming_message", {
        p_webhook_event_id: input.webhookEventId,
        p_event_type: input.eventType,
        p_sender_line_user_id: input.senderLineUserId,
        p_body: input.body,
        p_sent_at: input.sentAt.toISOString(),
      });

      if (error) throw error;

      const rows = (Array.isArray(data) ? data : [data]) as RecordIncomingRow[];
      const row = rows[0];

      if (!row) throw new Error("record_incoming_message returned no row");

      const result: RecordIncomingResult = {
        status: row.status,
        messageId: row.message_id,
      };

      return result;
    },

    async attachToDraft(input: AttachToDraftInput) {
      const items = input.items.map((item) => ({
        menu_id: item.menuId,
        name: item.name,
        quantity: item.quantity,
        unit_price: item.unitPrice,
        options: item.options.map((option) => ({
          option_value_id: option.optionValueId,
          name: option.name,
          additional_price: option.additionalPrice,
        })),
      }));

      const { data, error } = await client.rpc("attach_message_to_draft", {
        p_message_id: input.messageId,
        p_sender_line_user_id: input.senderLineUserId,
        p_sent_at: input.sentAt.toISOString(),
        p_items: items,
      });

      if (error) throw error;

      const rows = (Array.isArray(data) ? data : [data]) as AttachToDraftRow[];
      const row = rows[0];

      if (!row) throw new Error("attach_message_to_draft returned no row");

      const result: AttachToDraftResult = {
        orderId: row.order_id,
        created: row.created,
      };

      return result;
    },
  };
}
