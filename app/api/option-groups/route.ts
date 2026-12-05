import { NextResponse, type NextRequest } from "next/server";

import { requireApiSuperAdmin } from "@/src/auth/api";
import { createServiceClient } from "@/src/db/supabase";
import { jsonError } from "@/src/http/errors";
import {
  createOptionGroup,
  describeMenuAdminError,
  listMenuAdminData,
} from "@/src/menus/admin";

/** GET /api/option-groups — กลุ่มตัวเลือกพร้อมค่าภายใน */
export async function GET() {
  const auth = await requireApiSuperAdmin();
  if (!auth.ok) return auth.response;

  const data = await listMenuAdminData(createServiceClient());
  return NextResponse.json({ optionGroups: data.optionGroups });
}

/** POST /api/option-groups */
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
    const optionGroup = await createOptionGroup(createServiceClient(), body);
    return NextResponse.json({ optionGroup }, { status: 201 });
  } catch (error) {
    const mapped = describeMenuAdminError(error);
    if (mapped) return jsonError(mapped.status, mapped.code, mapped.message);
    throw error;
  }
}
