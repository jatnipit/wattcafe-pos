import { NextResponse, type NextRequest } from "next/server";

import { requireApiSuperAdmin } from "@/src/auth/api";
import { unlinkLineAccount } from "@/src/auth/line-links";
import { setUserStatus } from "@/src/auth/users";
import type { AppUserStatus } from "@/src/auth/viewer";
import { createServiceClient } from "@/src/db/supabase";
import { jsonError } from "@/src/http/errors";

const UUID_PATTERN =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * Super Admin เท่านั้น
 *
 * - `{ status }` ระงับหรือเปิดบัญชี Staff (role เปลี่ยนไม่ได้)
 * - `{ action: "unlink_line" }` ยกเลิกการเชื่อม LINE ของบัญชีนั้น (ADR-0009)
 */
export async function PATCH(
  request: NextRequest,
  context: RouteContext<"/api/admin/users/[id]">,
) {
  const auth = await requireApiSuperAdmin();
  if (!auth.ok) return auth.response;

  const { id } = await context.params;

  if (!UUID_PATTERN.test(id)) {
    return jsonError(404, "not_found", "ไม่พบบัญชีนี้");
  }

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return jsonError(422, "invalid_body", "body ต้องเป็น JSON");
  }

  const record =
    typeof body === "object" && body !== null
      ? (body as Record<string, unknown>)
      : {};

  if (record.action === "unlink_line") {
    const found = await unlinkLineAccount(createServiceClient(), id);

    if (!found) {
      return jsonError(404, "not_found", "ไม่พบบัญชีนี้");
    }

    return NextResponse.json({
      user: { id, lineUserId: null, lineLinkedAt: null },
    });
  }

  const status = record.status;

  if (status !== "active" && status !== "suspended") {
    return jsonError(
      422,
      "invalid_status",
      "status ต้องเป็น active หรือ suspended",
    );
  }

  if (id === auth.viewer.id && status === "suspended") {
    return jsonError(
      409,
      "cannot_suspend_self",
      "ระงับบัญชีของตัวเองไม่ได้",
    );
  }

  const user = await setUserStatus(
    createServiceClient(),
    id,
    status as AppUserStatus,
  );

  if (!user) {
    return jsonError(404, "not_found", "ไม่พบบัญชีนี้");
  }

  return NextResponse.json({ user });
}
