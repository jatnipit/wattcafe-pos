import { NextResponse, type NextRequest } from "next/server";

import { requireApiViewer } from "@/src/auth/api";
import { createServiceClient } from "@/src/db/supabase";
import { jsonError } from "@/src/http/errors";
import { createManualOrder, InvalidOrderError } from "@/src/orders/service";

/**
 * POST /api/orders
 *
 * Staff หรือ Super Admin สร้างออเดอร์ร่างเองได้โดยไม่มีข้อความจากลูกค้า
 * (ออเดอร์ทางโทรศัพท์หรือหน้าร้าน)
 *
 * body:
 *   {
 *     "customerName": "ป้าแดง",
 *     "note": "ไม่หวาน",
 *     "address": "99/349",
 *     "items": [
 *       { "name": "ชาไทย", "quantity": 1, "unitPrice": 3000, "options": [] }
 *     ]
 *   }
 *
 * unitPrice เป็นจำนวนเต็มหน่วยสตางค์ และเว้นว่างได้ (null) เพื่อให้ระบบ
 * เติมราคาเริ่มต้นตอนยืนยัน
 */
export async function POST(request: NextRequest) {
  const auth = await requireApiViewer();
  if (!auth.ok) return auth.response;

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return jsonError(422, "invalid_body", "body ต้องเป็น JSON");
  }

  try {
    const order = await createManualOrder(createServiceClient(), body);
    return NextResponse.json({ order }, { status: 201 });
  } catch (error) {
    if (error instanceof InvalidOrderError) {
      return jsonError(422, "invalid_order", error.message);
    }
    throw error;
  }
}
