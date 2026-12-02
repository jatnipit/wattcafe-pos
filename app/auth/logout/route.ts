import { NextResponse, type NextRequest } from "next/server";

import { createAppServerClient } from "@/src/auth/server";

/**
 * ออกจากระบบและเพิกถอน refresh token ทั้งหมดของผู้ใช้
 *
 * scope = global สำคัญกว่าการลบ cookie อย่างเดียว: ถ้ามือถือเครื่องหนึ่งหาย
 * การล็อกเอาต์จากอีกเครื่องจะทำให้ refresh token เดิมใช้ไม่ได้ทันที
 */
export async function POST(request: NextRequest) {
  const supabase = await createAppServerClient();
  const { error } = await supabase.auth.signOut({ scope: "global" });

  if (error) {
    // ยังล้าง cookie ภายในให้เสมอ แล้วให้ผู้ใช้ล็อกอินใหม่
    console.error("เพิกถอน session ไม่สำเร็จ", error.message);
  }

  const loginUrl = new URL("/login", request.nextUrl.origin);
  return NextResponse.redirect(loginUrl, 303);
}
