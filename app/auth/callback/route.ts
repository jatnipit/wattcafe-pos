import { NextResponse, type NextRequest } from "next/server";

import { safeNextPath } from "@/src/auth/paths";
import { createAppServerClient } from "@/src/auth/server";

/** รับ code จาก Supabase แล้วแลกเป็น session ใน cookie */
export async function GET(request: NextRequest) {
  const params = request.nextUrl.searchParams;
  const origin = request.nextUrl.origin;
  const next = safeNextPath(params.get("next"));

  if (params.get("error")) {
    return NextResponse.redirect(new URL("/login?error=denied", origin));
  }

  const code = params.get("code");
  if (!code) {
    return NextResponse.redirect(new URL("/login?error=missing_code", origin));
  }

  const supabase = await createAppServerClient();
  const { error } = await supabase.auth.exchangeCodeForSession(code);

  if (error) {
    console.error("แลก code เป็น session ไม่สำเร็จ", error.message);
    return NextResponse.redirect(new URL("/login?error=exchange", origin));
  }

  return NextResponse.redirect(new URL(next, origin));
}
