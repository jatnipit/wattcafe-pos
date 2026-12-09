import { NextResponse, type NextRequest } from "next/server";

import { requireApiViewer } from "@/src/auth/api";
import { createServiceClient } from "@/src/db/supabase";
import { jsonError } from "@/src/http/errors";
import {
  CancelReasonRequiredError,
  InvalidOrderError,
  InvalidTransitionError,
  isOrderId,
  OrderNotFoundError,
  OrderTransitionForbiddenError,
  OrderVersionConflictError,
  transitionOrder,
} from "@/src/orders/service";

/**
 * POST /api/orders/:id/transition
 *
 * body: { "version": 2, "status": "delivering", "reason": "..." }
 *
 * เดินสถานะทีละขั้น received → delivering → delivered
 * หรือยกเลิกด้วย status = "cancelled" ตามกติกา:
 * - Staff ยกเลิกได้ที่ received
 * - ที่ delivering ต้องเป็น Super Admin และต้องมี reason
 * - ไม่มีสถานะ preparing ในสัญญาของ API
 *
 * ผู้ทำอ่านจาก session ไม่ใช่ body เพื่อไม่ให้ client ปลอมบทบาทได้
 */
export async function POST(
  request: NextRequest,
  context: RouteContext<"/api/orders/[id]/transition">,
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
    const order = await transitionOrder(
      createServiceClient(),
      id,
      body,
      { id: auth.viewer.id, role: auth.viewer.role },
    );
    return NextResponse.json({ order });
  } catch (error) {
    if (error instanceof InvalidOrderError) {
      return jsonError(422, "invalid_order", error.message);
    }
    if (error instanceof OrderNotFoundError) {
      return jsonError(404, "not_found", error.message);
    }
    if (error instanceof OrderVersionConflictError) {
      return jsonError(409, "version_conflict", error.message);
    }
    if (error instanceof InvalidTransitionError) {
      return jsonError(409, "invalid_transition", error.message);
    }
    if (error instanceof OrderTransitionForbiddenError) {
      return jsonError(403, "forbidden", error.message);
    }
    if (error instanceof CancelReasonRequiredError) {
      return jsonError(422, "reason_required", error.message);
    }
    throw error;
  }
}
