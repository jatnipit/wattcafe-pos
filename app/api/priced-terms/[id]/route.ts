import { NextResponse, type NextRequest } from "next/server";

import { requireApiSuperAdmin } from "@/src/auth/api";
import { createServiceClient } from "@/src/db/supabase";
import { jsonError } from "@/src/http/errors";
import {
  deletePricedTerm,
  describeMenuAdminError,
  isMenuAdminId,
} from "@/src/menus/admin";

/** DELETE /api/priced-terms/:id */
export async function DELETE(
  _request: NextRequest,
  context: RouteContext<"/api/priced-terms/[id]">,
) {
  const auth = await requireApiSuperAdmin();
  if (!auth.ok) return auth.response;

  const { id } = await context.params;
  if (!isMenuAdminId(id)) {
    return jsonError(404, "not_found", "ไม่พบคำเรียกนี้");
  }

  try {
    await deletePricedTerm(createServiceClient(), id);
    return NextResponse.json({ ok: true });
  } catch (error) {
    const mapped = describeMenuAdminError(error);
    if (mapped) return jsonError(mapped.status, mapped.code, mapped.message);
    throw error;
  }
}
