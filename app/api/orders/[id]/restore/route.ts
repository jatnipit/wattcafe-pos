import { NextResponse, type NextRequest } from "next/server";

import { requireApiViewer } from "@/src/auth/api";
import { createServiceClient } from "@/src/db/supabase";
import { jsonError } from "@/src/http/errors";
import {
  isOrderId,
  OrderNotFoundError,
  OrderNotDeletedError,
  OrderNotRestorableError,
  restoreOrder,
} from "@/src/orders/service";

/**
 * POST /api/orders/:id/restore
 *
 * นำใบกลับจากถังขยะพร้อมสถานะและรายการเดิม
 * ใบที่ถูกล้างถาวรแล้วจะไม่พบ และตอบ 404
 */
export async function POST(
  _request: NextRequest,
  context: RouteContext<"/api/orders/[id]/restore">,
) {
  const auth = await requireApiViewer();
  if (!auth.ok) return auth.response;

  const { id } = await context.params;
  if (!isOrderId(id)) {
    return jsonError(404, "not_found", "ไม่พบออเดอร์นี้");
  }

  try {
    const order = await restoreOrder(createServiceClient(), id);
    return NextResponse.json({ order });
  } catch (error) {
    if (error instanceof OrderNotFoundError) {
      return jsonError(404, "not_found", error.message);
    }
    if (error instanceof OrderNotDeletedError) {
      return jsonError(409, "not_deleted", error.message);
    }
    if (error instanceof OrderNotRestorableError) {
      return jsonError(409, "not_restorable", error.message);
    }
    throw error;
  }
}
