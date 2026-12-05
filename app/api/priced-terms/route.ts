import { NextResponse, type NextRequest } from "next/server";

import { requireApiSuperAdmin } from "@/src/auth/api";
import { createServiceClient } from "@/src/db/supabase";
import { jsonError } from "@/src/http/errors";
import {
  createPricedTerm,
  describeMenuAdminError,
} from "@/src/menus/admin";

/**
 * POST /api/priced-terms
 *
 * body: { "term": "ชาไทยเย็น", "menuId": "..." }
 *   หรือ { "term": "หวานน้อย", "optionValueId": "..." }
 *
 * คำที่ normalize แล้วซ้ำกับเมนูหรือค่าตัวเลือกใด ๆ ถูกปฏิเสธด้วย 409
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

  try {
    const term = await createPricedTerm(createServiceClient(), body);
    return NextResponse.json({ term }, { status: 201 });
  } catch (error) {
    const mapped = describeMenuAdminError(error);
    if (mapped) return jsonError(mapped.status, mapped.code, mapped.message);
    throw error;
  }
}
