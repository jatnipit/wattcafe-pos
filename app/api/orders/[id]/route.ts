import { NextResponse, type NextRequest } from "next/server";

import { requireApiViewer } from "@/src/auth/api";
import { createServiceClient } from "@/src/db/supabase";
import { jsonError } from "@/src/http/errors";
import {
  deleteDraftOrder,
  InvalidOrderError,
  isOrderId,
  OrderNotFoundError,
  OrderVersionConflictError,
  OrderNotDraftError,
  updateDraftOrder,
} from "@/src/orders/service";

/**
 * PATCH /api/orders/:id
 *
 * แก้รายการ ชื่อลูกค้า หมายเหตุ และที่อยู่ของออเดอร์ร่าง
 * ต้องส่ง version ที่อ่านมาก่อนหน้า ระบบจะปฏิเสธด้วย 409 ถ้ามีคนอื่นแก้ไปแล้ว
 */
export async function PATCH(
  request: NextRequest,
  context: RouteContext<"/api/orders/[id]">,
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
    const order = await updateDraftOrder(createServiceClient(), id, body);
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

/**
 * DELETE /api/orders/:id
 *
 * ย้ายใบร่างเข้าถังขยะ ใบยังกู้คืนได้จนถึงรอบล้างถัดไป
 * ออเดอร์ที่ยืนยันแล้วลบไม่ได้และตอบ 409 ให้ใช้การยกเลิกแทน
 */
export async function DELETE(
  request: NextRequest,
  context: RouteContext<"/api/orders/[id]">,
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
    const order = await deleteDraftOrder(createServiceClient(), id, body);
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
