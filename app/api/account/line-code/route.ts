import { NextResponse } from "next/server";

import { requireApiViewer } from "@/src/auth/api";
import { issueLineLinkCode } from "@/src/auth/line-links";
import { createServiceClient } from "@/src/db/supabase";
import { requireEnv } from "@/src/env";
import { jsonError } from "@/src/http/errors";

/**
 * Staff ที่ล็อกอินสร้างรหัสผูก LINE ของตัวเอง
 *
 * รหัสมีอายุ 10 นาที ใช้ครั้งเดียว และการขอใหม่ยกเลิกรหัสเก่าที่ยังไม่ถูกใช้
 * ตัวรหัสส่งกลับใน response นี้เท่านั้น ไม่เก็บใน URL หรือ log
 */
export async function POST() {
  const auth = await requireApiViewer();
  if (!auth.ok) return auth.response;

  if (auth.viewer.lineUserId) {
    return alreadyLinkedResponse();
  }

  const result = await issueLineLinkCode(
    createServiceClient(),
    auth.viewer.id,
    requireEnv("LINE_LINK_CODE_PEPPER"),
  );

  if (!result.ok) {
    if (result.reason === "already_linked") {
      return alreadyLinkedResponse();
    }

    if (result.reason === "user_inactive") {
      return jsonError(403, "forbidden", "บัญชีนี้ไม่ได้รับอนุญาต");
    }

    return jsonError(404, "not_found", "ไม่พบบัญชีนี้");
  }

  return NextResponse.json(
    { code: result.code, expiresAt: result.expiresAt },
    { status: 201 },
  );
}

function alreadyLinkedResponse() {
  return jsonError(
    409,
    "already_linked",
    "บัญชีนี้ผูก LINE แล้ว ถ้าจะเปลี่ยนให้ Super Admin ยกเลิกการเชื่อมก่อน",
  );
}
