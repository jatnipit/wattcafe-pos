import { NextResponse, type NextRequest } from "next/server";

import { requireApiSuperAdmin } from "@/src/auth/api";
import { createServiceClient } from "@/src/db/supabase";
import { jsonError } from "@/src/http/errors";
import {
  deleteOptionValue,
  describeMenuAdminError,
  isMenuAdminId,
  updateOptionValue,
} from "@/src/menus/admin";

/** PATCH /api/option-values/:id */
export async function PATCH(
  request: NextRequest,
  context: RouteContext<"/api/option-values/[id]">,
) {
  const auth = await requireApiSuperAdmin();
  if (!auth.ok) return auth.response;

  const { id } = await context.params;
  if (!isMenuAdminId(id)) {
    return jsonError(404, "not_found", "ไม่พบค่าตัวเลือกนี้");
  }

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return jsonError(422, "invalid_body", "body ต้องเป็น JSON");
  }

  try {
    const optionValue = await updateOptionValue(
      createServiceClient(),
      id,
      body,
    );
    return NextResponse.json({ optionValue });
  } catch (error) {
    const mapped = describeMenuAdminError(error);
    if (mapped) return jsonError(mapped.status, mapped.code, mapped.message);
    throw error;
  }
}

/** DELETE /api/option-values/:id */
export async function DELETE(
  _request: NextRequest,
  context: RouteContext<"/api/option-values/[id]">,
) {
  const auth = await requireApiSuperAdmin();
  if (!auth.ok) return auth.response;

  const { id } = await context.params;
  if (!isMenuAdminId(id)) {
    return jsonError(404, "not_found", "ไม่พบค่าตัวเลือกนี้");
  }

  try {
    await deleteOptionValue(createServiceClient(), id);
    return NextResponse.json({ ok: true });
  } catch (error) {
    const mapped = describeMenuAdminError(error);
    if (mapped) return jsonError(mapped.status, mapped.code, mapped.message);
    throw error;
  }
}
