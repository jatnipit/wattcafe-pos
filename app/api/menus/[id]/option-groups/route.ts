import { NextResponse, type NextRequest } from "next/server";

import { requireApiSuperAdmin } from "@/src/auth/api";
import { createServiceClient } from "@/src/db/supabase";
import { jsonError } from "@/src/http/errors";
import {
  describeMenuAdminError,
  isMenuAdminId,
  linkMenuOptionGroup,
} from "@/src/menus/admin";

/** POST /api/menus/:id/option-groups — ผูกกลุ่มตัวเลือกเข้ากับเมนู */
export async function POST(
  request: NextRequest,
  context: RouteContext<"/api/menus/[id]/option-groups">,
) {
  const auth = await requireApiSuperAdmin();
  if (!auth.ok) return auth.response;

  const { id } = await context.params;
  if (!isMenuAdminId(id)) {
    return jsonError(404, "not_found", "ไม่พบเมนูนี้");
  }

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return jsonError(422, "invalid_body", "body ต้องเป็น JSON");
  }

  try {
    await linkMenuOptionGroup(createServiceClient(), id, body);
    return NextResponse.json({ ok: true }, { status: 201 });
  } catch (error) {
    const mapped = describeMenuAdminError(error);
    if (mapped) return jsonError(mapped.status, mapped.code, mapped.message);
    throw error;
  }
}
