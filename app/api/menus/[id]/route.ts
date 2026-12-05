import { NextResponse, type NextRequest } from "next/server";

import { requireApiSuperAdmin } from "@/src/auth/api";
import { createServiceClient } from "@/src/db/supabase";
import { jsonError } from "@/src/http/errors";
import {
  deleteMenu,
  describeMenuAdminError,
  InvalidMenuAdminError,
  isMenuAdminId,
  MenuAdminNotFoundError,
  updateMenu,
} from "@/src/menus/admin";

/** PATCH /api/menus/:id — แก้ชื่อ ราคา และสถานะเปิดขาย */
export async function PATCH(
  request: NextRequest,
  context: RouteContext<"/api/menus/[id]">,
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
    const menu = await updateMenu(createServiceClient(), id, body);
    return NextResponse.json({ menu });
  } catch (error) {
    const mapped = describeMenuAdminError(error);
    if (mapped) return jsonError(mapped.status, mapped.code, mapped.message);
    throw error;
  }
}

/** DELETE /api/menus/:id — ประวัติออเดอร์ยังเก็บชื่อเมนูเดิมไว้ */
export async function DELETE(
  _request: NextRequest,
  context: RouteContext<"/api/menus/[id]">,
) {
  const auth = await requireApiSuperAdmin();
  if (!auth.ok) return auth.response;

  const { id } = await context.params;
  if (!isMenuAdminId(id)) {
    return jsonError(404, "not_found", "ไม่พบเมนูนี้");
  }

  try {
    await deleteMenu(createServiceClient(), id);
    return NextResponse.json({ ok: true });
  } catch (error) {
    if (error instanceof MenuAdminNotFoundError) {
      return jsonError(404, "not_found", error.message);
    }
    if (error instanceof InvalidMenuAdminError) {
      return jsonError(422, "invalid_menu_admin", error.message);
    }
    throw error;
  }
}
