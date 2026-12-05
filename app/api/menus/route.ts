import { NextResponse, type NextRequest } from "next/server";

import { requireApiSuperAdmin } from "@/src/auth/api";
import { createServiceClient } from "@/src/db/supabase";
import { jsonError } from "@/src/http/errors";
import {
  createMenus,
  DuplicateMenuTermError,
  InvalidMenuError,
} from "@/src/menus/service";
import { listMenuAdminData } from "@/src/menus/admin";

/**
 * GET /api/menus
 *
 * Super Admin เท่านั้น: ข้อมูลเมนู กลุ่มตัวเลือก ค่าตัวเลือก และคำเรียก
 * สำหรับหน้าจอจัดการ
 */
export async function GET() {
  const auth = await requireApiSuperAdmin();
  if (!auth.ok) return auth.response;

  const data = await listMenuAdminData(createServiceClient());
  return NextResponse.json(data);
}

/**
 * POST /api/menus
 *
 * Super Admin เท่านั้น: เพิ่มเมนูหลายรายการพร้อม priced term ของชื่อเมนู
 *
 * body:
 *   { "menus": [{ "name": "ชา", "basePrice": 2500 }] }
 * หรือส่งเป็น array ตรง ๆ ก็ได้
 *
 * basePrice เป็นจำนวนเต็มหน่วยสตางค์ (ไม่ใส่ = 0)
 * ชื่อที่ normalize แล้วซ้ำกับเมนูหรือค่าตัวเลือกเดิมจะถูกปฏิเสธทั้งชุด
 */
export async function POST(request: NextRequest) {
  const auth = await requireApiSuperAdmin();
  if (!auth.ok) return auth.response;

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return jsonError(422, "invalid_body", "body ต้องเป็น JSON");
  }

  const rawMenus = Array.isArray(body)
    ? body
    : typeof body === "object" && body !== null
      ? (body as Record<string, unknown>).menus
      : undefined;

  try {
    const menus = await createMenus(createServiceClient(), rawMenus);
    return NextResponse.json({ menus }, { status: 201 });
  } catch (error) {
    if (error instanceof InvalidMenuError) {
      return jsonError(422, "invalid_menu", error.message);
    }
    if (error instanceof DuplicateMenuTermError) {
      return jsonError(409, "duplicate_term", error.message);
    }
    throw error;
  }
}
