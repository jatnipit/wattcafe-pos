import type { SupabaseClient } from "@supabase/supabase-js";

import { createAppServerClient } from "@/src/auth/server";

/** บทบาทต้องตรงกับ enum public.user_role (GLOSSARY: Staff / Super Admin) */
export type AppRole = "staff" | "super_admin";

/** สถานะต้องตรงกับ enum public.user_status */
export type AppUserStatus = "active" | "suspended";

export type Viewer = {
  id: string;
  email: string;
  displayName: string;
  role: AppRole;
  status: AppUserStatus;
  /** LINE ที่ผูกกับบัญชีนี้ (null = ยังไม่ผูก) ADR-0009 */
  lineUserId: string | null;
  lineLinkedAt: string | null;
};

/**
 * ผลของการหาตัวผู้ใช้ปัจจุบัน แยก "ไม่มี session" ออกจาก "มี session แต่ไม่มีสิทธิ์"
 * เพื่อให้หน้าเว็บและ API ตอบต่างกันได้ (401 กับ 403)
 */
export type ViewerLookup =
  | { kind: "anonymous" }
  | { kind: "unregistered" }
  | { kind: "viewer"; viewer: Viewer };

type UserRow = {
  id: string;
  supabase_user_id: string;
  email: string;
  display_name: string;
  role: AppRole;
  status: AppUserStatus;
  line_user_id: string | null;
  line_linked_at: string | null;
};

/**
 * PostgREST ตอบรหัสเหล่านี้เมื่อคำขอไม่มี JWT ที่ใช้ได้ หรือ role anon
 * ไม่มีสิทธิ์เรียกฟังก์ชัน (42501) ซึ่งแปลว่ายังไม่ได้ล็อกอิน
 */
const ANONYMOUS_ERROR_CODES = new Set(["42501", "PGRST301", "PGRST302"]);

/**
 * อ่านบัญชีของเจ้าของ session จากฐานข้อมูลทุกครั้ง
 *
 * ฟังก์ชัน claim_app_user() ทำงานด้วย JWT ของผู้ใช้เอง: PostgREST ตรวจ
 * ลายเซ็นและวันหมดอายุให้ก่อน แล้วฐานข้อมูลจึงผูก supabase_user_id กับ
 * บัญชีที่สร้างล่วงหน้าด้วยอีเมล (ครั้งแรก) และคืน role/status ปัจจุบัน
 *
 * จึงไม่มีการอ่าน role จาก claim ใน token และการระงับบัญชีมีผลทันที
 */
export async function loadViewer(
  client?: SupabaseClient,
): Promise<ViewerLookup> {
  const supabase = client ?? (await createAppServerClient());
  const { data, error } = await supabase.rpc("claim_app_user");

  if (error) {
    if (
      ANONYMOUS_ERROR_CODES.has(error.code ?? "") ||
      /permission denied|jwt|token/i.test(error.message)
    ) {
      return { kind: "anonymous" };
    }
    throw error;
  }

  const row = (Array.isArray(data) ? data[0] : data) as UserRow | null;
  if (!row) {
    // ล็อกอินสำเร็จแต่ไม่มีบัญชีในระบบ (หรืออีเมลถูกผูกกับบัญชีอื่นแล้ว)
    return { kind: "unregistered" };
  }

  return {
    kind: "viewer",
    viewer: {
      id: row.id,
      email: row.email,
      displayName: row.display_name,
      role: row.role,
      status: row.status,
      lineUserId: row.line_user_id,
      lineLinkedAt: row.line_linked_at,
    },
  };
}
