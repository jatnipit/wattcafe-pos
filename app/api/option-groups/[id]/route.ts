import { NextResponse, type NextRequest } from "next/server";

import { requireApiSuperAdmin } from "@/src/auth/api";
import { createServiceClient } from "@/src/db/supabase";
import { jsonError } from "@/src/http/errors";
import {
  deleteOptionGroup,
  describeMenuAdminError,
  isMenuAdminId,
  updateOptionGroup,
} from "@/src/menus/admin";

/** PATCH /api/option-groups/:id */
export async function PATCH(
  request: NextRequest,
  context: RouteContext<"/api/option-groups/[id]">,
) {
  const auth = await requireApiSuperAdmin();
  if (!auth.ok) return auth.response;

  const { id } = await context.params;
  if (!isMenuAdminId(id)) {
    return jsonError(404, "not_found", "ไม่พบกลุ่มตัวเลือกนี้");
  }

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return jsonError(422, "invalid_body", "body ต้องเป็น JSON");
  }

  try {
    const optionGroup = await updateOptionGroup(
      createServiceClient(),
      id,
      body,
    );
    return NextResponse.json({ optionGroup });
  } catch (error) {
    const mapped = describeMenuAdminError(error);
    if (mapped) return jsonError(mapped.status, mapped.code, mapped.message);
    throw error;
  }
}

/** DELETE /api/option-groups/:id — ลบค่าตัวเลือกและคำเรียกในกลุ่มตามไปด้วย */
export async function DELETE(
  _request: NextRequest,
  context: RouteContext<"/api/option-groups/[id]">,
) {
  const auth = await requireApiSuperAdmin();
  if (!auth.ok) return auth.response;

  const { id } = await context.params;
  if (!isMenuAdminId(id)) {
    return jsonError(404, "not_found", "ไม่พบกลุ่มตัวเลือกนี้");
  }

  try {
    await deleteOptionGroup(createServiceClient(), id);
    return NextResponse.json({ ok: true });
  } catch (error) {
    const mapped = describeMenuAdminError(error);
    if (mapped) return jsonError(mapped.status, mapped.code, mapped.message);
    throw error;
  }
}
