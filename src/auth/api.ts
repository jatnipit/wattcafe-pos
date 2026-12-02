import type { NextResponse } from "next/server";

import { loadViewer, type Viewer } from "@/src/auth/viewer";
import { jsonError } from "@/src/http/errors";

export type ApiAuthResult =
  | { ok: true; viewer: Viewer }
  | { ok: false; response: NextResponse };

/**
 * ตรวจ session และบัญชีสำหรับ API
 *
 * 401 = ยังไม่ได้ล็อกอิน, 403 = ล็อกอินแล้วแต่ไม่มีบัญชี/ถูกระงับ/สิทธิ์ไม่พอ
 */
export async function requireApiViewer(): Promise<ApiAuthResult> {
  const lookup = await loadViewer();

  if (lookup.kind === "anonymous") {
    return {
      ok: false,
      response: jsonError(401, "unauthenticated", "ต้องเข้าสู่ระบบก่อน"),
    };
  }

  if (lookup.kind === "unregistered" || lookup.viewer.status !== "active") {
    return {
      ok: false,
      response: jsonError(403, "forbidden", "บัญชีนี้ไม่ได้รับอนุญาต"),
    };
  }

  return { ok: true, viewer: lookup.viewer };
}

export async function requireApiSuperAdmin(): Promise<ApiAuthResult> {
  const result = await requireApiViewer();
  if (!result.ok) return result;

  if (result.viewer.role !== "super_admin") {
    return {
      ok: false,
      response: jsonError(403, "forbidden", "ต้องเป็น Super Admin"),
    };
  }

  return result;
}
