import { createServerClient } from "@supabase/ssr";
import { cookies } from "next/headers";

import { requireEnv } from "@/src/env";

/**
 * Supabase client ฝั่งเซิร์ฟเวอร์ที่ถือ session ของผู้ใช้จาก cookie
 *
 * ใช้ anon key (ไม่ใช่ service role) เพื่อให้ PostgREST ตรวจ JWT และ RLS
 * ให้เองทุกคำขอ ไม่ต้องเชื่อข้อมูลที่อ่านจาก cookie
 */
export async function createAppServerClient() {
  const cookieStore = await cookies();

  return createServerClient(
    requireEnv("NEXT_PUBLIC_SUPABASE_URL"),
    requireEnv("NEXT_PUBLIC_SUPABASE_ANON_KEY"),
    {
      cookies: {
        getAll: () => cookieStore.getAll(),
        setAll: (cookiesToSet) => {
          try {
            for (const { name, value, options } of cookiesToSet) {
              cookieStore.set(name, value, options);
            }
          } catch {
            // Server Component ตั้ง cookie ไม่ได้ตามข้อจำกัดของ Next
            // proxy.ts คือที่ที่ refresh token ถูกเขียนกลับไปยังเบราว์เซอร์
          }
        },
      },
    },
  );
}
