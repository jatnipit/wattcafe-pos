import { NextResponse, type NextRequest } from "next/server";

import { requireApiSuperAdmin } from "@/src/auth/api";
import { createServiceClient } from "@/src/db/supabase";
import { jsonError } from "@/src/http/errors";
import {
  describeMenuAdminError,
  isMenuAdminId,
  unlinkMenuOptionGroup,
} from "@/src/menus/admin";

/** DELETE /api/menus/:id/option-groups/:groupId — เลิกผูกกลุ่ม */
export async function DELETE(
  _request: NextRequest,
  context: RouteContext<"/api/menus/[id]/option-groups/[groupId]">,
) {
  const auth = await requireApiSuperAdmin();
  if (!auth.ok) return auth.response;

  const { id, groupId } = await context.params;
  if (!isMenuAdminId(id) || !isMenuAdminId(groupId)) {
    return jsonError(404, "not_found", "ไม่พบเมนูหรือกลุ่มตัวเลือกนี้");
  }

  try {
    await unlinkMenuOptionGroup(createServiceClient(), id, groupId);
    return NextResponse.json({ ok: true });
  } catch (error) {
    const mapped = describeMenuAdminError(error);
    if (mapped) return jsonError(mapped.status, mapped.code, mapped.message);
    throw error;
  }
}
