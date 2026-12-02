import { createServerClient } from "@supabase/ssr";
import { NextResponse, type NextRequest } from "next/server";

/**
 * หน้าเว็บที่เข้าได้โดยไม่ต้องล็อกอิน
 *
 * API ไม่อยู่ในรายการนี้เพราะ route handler ตอบ 401/403 เอง
 * (proxy ไม่ควรเปลี่ยนสถานะ HTTP ของ API เป็น redirect)
 */
const PUBLIC_PATHS = new Set(["/login", "/unauthorized"]);
const PUBLIC_PREFIXES = ["/auth"];

/** refresh ล่วงหน้ากี่วินาทีก่อน token หมดอายุ */
const REFRESH_MARGIN_SECONDS = 60;

function isPublicPage(pathname: string): boolean {
  return (
    PUBLIC_PATHS.has(pathname) ||
    PUBLIC_PREFIXES.some(
      (prefix) => pathname === prefix || pathname.startsWith(`${prefix}/`),
    )
  );
}

/**
 * Proxy ทำสองอย่างเท่านั้น:
 * 1. refresh access token ที่ใกล้หมดอายุแล้วเขียน cookie กลับ (ถ้าไม่มี proxy
 *    ผู้ใช้จะหลุดทุกชั่วโมงเพราะ RSC ตั้ง cookie ไม่ได้)
 * 2. เด้งไป /login แบบ optimistic เมื่อยังไม่มี session
 *
 * การตรวจสิทธิ์จริงอยู่ใน loadViewer() ซึ่งอ่าน role จากฐานข้อมูลทุกครั้ง
 */
export async function proxy(request: NextRequest) {
  const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const supabaseAnonKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;

  // ปล่อยให้หน้าเว็บรายงาน env ที่ขาดด้วยข้อความของแอปเอง
  if (!supabaseUrl || !supabaseAnonKey) {
    return NextResponse.next();
  }

  let response = NextResponse.next({ request });

  const supabase = createServerClient(supabaseUrl, supabaseAnonKey, {
    cookies: {
      getAll: () => request.cookies.getAll(),
      setAll: (cookiesToSet, headers) => {
        // ให้ route ที่ตามมาเห็น token ใหม่ในคำขอเดียวกัน
        for (const { name, value } of cookiesToSet) {
          request.cookies.set(name, value);
        }

        response = NextResponse.next({ request });

        for (const { name, value, options } of cookiesToSet) {
          response.cookies.set(name, value, options);
        }
        // กัน response ที่มี Set-Cookie ถูก cache
        for (const [key, value] of Object.entries(headers)) {
          response.headers.set(key, value);
        }
      },
    },
  });

  // client ฝั่งเซิร์ฟเวอร์ตั้ง autoRefreshToken = false (ตั้งใจ ไม่ให้มี timer
  // ใน process ของ request) จึงต้องสั่ง refresh เองเมื่อ token ใกล้หมดอายุ
  // ไม่งั้นผู้ใช้จะหลุดทุกชั่วโมงแม้ยังใช้งานอยู่
  let session = (await supabase.auth.getSession()).data.session;

  if (session?.expires_at) {
    const secondsLeft =
      session.expires_at - Math.floor(Date.now() / 1000);

    if (secondsLeft <= REFRESH_MARGIN_SECONDS) {
      const { data, error } = await supabase.auth.refreshSession({
        refresh_token: session.refresh_token,
      });

      // refresh ไม่สำเร็จ = session ใช้ไม่ได้แล้ว ปล่อยให้โค้ดด้านล่าง
      // เด้งไป /login (cookie เก่าจะถูกเขียนทับเมื่อล็อกอินใหม่)
      session = error ? null : data.session;
    }
  }

  const { pathname, search } = request.nextUrl;

  if (!session && !pathname.startsWith("/api/") && !isPublicPage(pathname)) {
    const loginUrl = request.nextUrl.clone();
    loginUrl.pathname = "/login";
    loginUrl.search = "";
    loginUrl.searchParams.set("next", `${pathname}${search}`);
    return NextResponse.redirect(loginUrl);
  }

  return response;
}

export const config = {
  matcher: [
    // ไม่แตะ webhook ของ LINE (ต้องเร็วและไม่มี cookie) และไฟล์ static
    "/((?!api/line|_next/static|_next/image|favicon.ico|.*\\.(?:svg|png|jpg|jpeg|gif|webp|ico)$).*)",
  ],
};
