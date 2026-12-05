import { NextResponse, type NextRequest } from "next/server";

import { requireApiViewer } from "@/src/auth/api";
import { createServiceClient } from "@/src/db/supabase";
import { jsonError } from "@/src/http/errors";
import {
  InvalidOrderError,
  isOrderId,
  OrderNotFoundError,
  OrderNotPayableError,
  OrderVersionConflictError,
  recordOrderPayment,
} from "@/src/orders/service";

/**
 * POST /api/orders/:id/payment
 *
 * body:
 *   {
 *     "version": 3,
 *     "status": "paid",          // unpaid | paid
 *     "method": "cash",          // cash | transfer (ต้องมีเมื่อ paid)
 *     "amountReceived": 5000,    // สตางค์, ไม่บังคับ
 *     "transferReference": ""    // ไม่บังคับ
 *   }
 *
 * ระบบตั้ง paid_at ด้วยเวลาของเซิร์ฟเวอร์เมื่อเปลี่ยนเป็น paid ครั้งแรก
 * ไม่คำนวณเงินทอน ไม่รองรับจ่ายบางส่วน และไม่มีการคืนเงิน
 * ผู้ทำอ่านจาก session ไม่ใช่ body
 */
export async function POST(
  request: NextRequest,
  context: RouteContext<"/api/orders/[id]/payment">,
) {
  const auth = await requireApiViewer();
  if (!auth.ok) return auth.response;

  const { id } = await context.params;
  if (!isOrderId(id)) {
    return jsonError(404, "not_found", "ไม่พบออเดอร์นี้");
  }

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return jsonError(422, "invalid_body", "body ต้องเป็น JSON");
  }

  try {
    const result = await recordOrderPayment(
      createServiceClient(),
      id,
      body,
      { id: auth.viewer.id, role: auth.viewer.role },
    );
    return NextResponse.json(result);
  } catch (error) {
    if (error instanceof InvalidOrderError) {
      return jsonError(422, "invalid_payment", error.message);
    }
    if (error instanceof OrderNotFoundError) {
      return jsonError(404, "not_found", error.message);
    }
    if (error instanceof OrderVersionConflictError) {
      return jsonError(409, "version_conflict", error.message);
    }
    if (error instanceof OrderNotPayableError) {
      return jsonError(409, "not_payable", error.message);
    }
    throw error;
  }
}
