/**
 * ของกลางของการเปลี่ยนสถานะออเดอร์
 *
 * กระดานและหน้ารายละเอียดใช้ขั้นตอนเดียวกัน (received → delivering → delivered)
 * จึงเก็บป้ายข้อความและตัวยิง API ไว้ที่เดียวเพื่อไม่ให้สองหน้าต่างกัน
 */

export type AdvanceStep = {
  status: "delivering" | "delivered";
  label: string;
  busyLabel: string;
  /** true = ต้องยืนยันก่อน เพราะเป็นสถานะสุดท้าย */
  confirm: boolean;
};

export const ADVANCE_BY_STATUS: Record<string, AdvanceStep> = {
  received: {
    status: "delivering",
    label: "พร้อมส่ง",
    busyLabel: "กำลังอัปเดต...",
    confirm: false,
  },
  delivering: {
    status: "delivered",
    label: "ส่งสำเร็จ",
    busyLabel: "กำลังปิดงาน...",
    confirm: true,
  },
};

export type TransitionResult =
  | { ok: true }
  | { ok: false; status: number; message: string };

/** ยิง transition แล้วคืนผลแบบไม่ throw เพื่อให้ผู้เรียกเลือกแสดงข้อความเอง */
export async function postTransition(input: {
  orderId: string;
  version: number;
  status: string;
  reason?: string;
}): Promise<TransitionResult> {
  try {
    const response = await fetch(
      `/api/orders/${input.orderId}/transition`,
      {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          version: input.version,
          status: input.status,
          ...(input.reason === undefined ? {} : { reason: input.reason }),
        }),
      },
    );

    const data = (await response.json().catch(() => null)) as
      | { error?: { message?: string } }
      | null;

    if (!response.ok) {
      return {
        ok: false,
        status: response.status,
        message: data?.error?.message ?? "เปลี่ยนสถานะไม่สำเร็จ",
      };
    }

    return { ok: true };
  } catch {
    return {
      ok: false,
      status: 0,
      message: "เชื่อมต่อเซิร์ฟเวอร์ไม่ได้",
    };
  }
}
