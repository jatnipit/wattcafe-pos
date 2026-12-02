import { NextResponse, type NextRequest } from "next/server";

import { requireApiSuperAdmin } from "@/src/auth/api";
import {
  createStaffAccount,
  DuplicateAccountError,
  InvalidAccountError,
  listAppUsers,
} from "@/src/auth/users";
import { createServiceClient } from "@/src/db/supabase";
import { jsonError } from "@/src/http/errors";

/** Super Admin เท่านั้น: ดูบัญชีทั้งหมด */
export async function GET() {
  const auth = await requireApiSuperAdmin();
  if (!auth.ok) return auth.response;

  const users = await listAppUsers(createServiceClient());
  return NextResponse.json({ users });
}

/**
 * สร้างบัญชี Staff ล่วงหน้า
 *
 * อ่านเฉพาะ email/displayName จาก body — ถ้าส่ง role มาจะถูกเพิกเฉย
 * บทบาท Super Admin สร้างจาก API นี้ไม่ได้ (FR-072, ADR-0004)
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

  if (typeof body !== "object" || body === null) {
    return jsonError(422, "invalid_body", "body ต้องเป็น object");
  }

  const record = body as Record<string, unknown>;
  const email = typeof record.email === "string" ? record.email : "";
  const displayName =
    typeof record.displayName === "string" ? record.displayName : "";

  try {
    const user = await createStaffAccount(createServiceClient(), {
      email,
      displayName,
    });
    return NextResponse.json({ user }, { status: 201 });
  } catch (error) {
    if (error instanceof InvalidAccountError) {
      return jsonError(422, "invalid_input", error.message);
    }
    if (error instanceof DuplicateAccountError) {
      return jsonError(409, "duplicate_email", error.message);
    }
    throw error;
  }
}
