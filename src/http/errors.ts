import { NextResponse } from "next/server";

/** รูปแบบ error กลางของ API: แยกโค้ดให้ client ตัดสินใจได้โดยไม่ต้องอ่านข้อความ */
export function jsonError(
  status: 400 | 401 | 403 | 404 | 409 | 422,
  code: string,
  message: string,
): NextResponse {
  return NextResponse.json({ error: { code, message } }, { status });
}
