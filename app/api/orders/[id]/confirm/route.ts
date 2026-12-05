import { NextResponse, type NextRequest } from "next/server";

import { requireApiViewer } from "@/src/auth/api";
import { createServiceClient } from "@/src/db/supabase";
import { jsonError } from "@/src/http/errors";
import {
  confirmDraftOrder,
  InvalidOrderError,
  isOrderId,
  OrderNotFoundError,
  OrderNotDraftError,
  OrderVersionConflictError,
} from "@/src/orders/service";

/**
 * POST /api/orders/:id/confirm
 *
 * draft → received พร้อมสำเนารายการและราคาที่ร้านแก้
 * ใบที่ไม่มีรายการเลยได้รายการเริ่มต้นหนึ่งรายการ
 * ต้องส่ง version ล่าสุดเพื่อกันการยืนยันซ้อนจากสองหน้าจอ
 */
export async function POST(
  request: NextRequest,
  context: RouteContext<"/api/orders/[id]/confirm">,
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
    const order = await confirmDraftOrder(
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
    if (error instanceof OrderNotDraftError) {
      return jsonError(409, "not_draft", error.message);
    }
    throw error;
  }
}
