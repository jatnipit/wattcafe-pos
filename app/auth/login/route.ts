import { NextResponse, type NextRequest } from "next/server";

import { safeNextPath } from "@/src/auth/paths";
import { createAppServerClient } from "@/src/auth/server";

/**
 * เริ่มล็อกอิน Google ผ่าน Supabase Auth
 *
 * ทำที่ฝั่งเซิร์ฟเวอร์เพื่อให้ PKCE code verifier ถูกเก็บใน cookie แบบ HttpOnly
 * และไม่ต้องส่ง anon key ให้เบราว์เซอร์สร้าง client เอง
 */
export async function GET(request: NextRequest) {
  const next = safeNextPath(request.nextUrl.searchParams.get("next"));
  const origin = request.nextUrl.origin;
  const callbackUrl = new URL("/auth/callback", origin);
  callbackUrl.searchParams.set("next", next);

  const supabase = await createAppServerClient();
  const { data, error } = await supabase.auth.signInWithOAuth({
    provider: "google",
    options: {
      redirectTo: callbackUrl.toString(),
      queryParams: { prompt: "select_account" },
    },
  });

  if (error || !data.url) {
    console.error("เริ่มล็อกอิน Google ไม่สำเร็จ", error?.message);
    return NextResponse.redirect(new URL("/login?error=oauth", origin));
  }

  return NextResponse.redirect(data.url);
}
