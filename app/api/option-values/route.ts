import { NextResponse, type NextRequest } from "next/server";

import { requireApiSuperAdmin } from "@/src/auth/api";
import { createServiceClient } from "@/src/db/supabase";
import { jsonError } from "@/src/http/errors";
import {
  createOptionValue,
  describeMenuAdminError,
} from "@/src/menus/admin";

/**
 * POST /api/option-values
 *
 * body: { "optionGroupId": "...", "name": "หวานน้อย",
 *         "additionalPrice": 0, "isActive": true }
 *
 * สร้าง priced term ของชื่อให้อัตโนมัติ เพื่อให้ข้อความถัดไปจับได้ทันที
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
    const optionValue = await createOptionValue(
      createServiceClient(),
      body,
    );
    return NextResponse.json({ optionValue }, { status: 201 });
  } catch (error) {
    const mapped = describeMenuAdminError(error);
    if (mapped) return jsonError(mapped.status, mapped.code, mapped.message);
    throw error;
  }
}
