import type { SupabaseClient } from "@supabase/supabase-js";

import type { AppRole } from "@/src/auth/viewer";
import {
  generateLinkCode,
  hashLinkCode,
  type LinkRedeemOutcome,
  type LinkRedeemResult,
} from "@/src/line/link";

export type LinkedStaff = {
  userId: string;
  displayName: string;
  role: AppRole;
};

export type IssueLineLinkCodeResult =
  | { ok: true; code: string; expiresAt: string }
  | {
      ok: false;
      reason: "already_linked" | "user_not_found" | "user_inactive";
    };

export type RedeemLineLinkInput = {
  lineUserId: string;
  codeHash: string;
  /** ใช้กัน LINE ส่ง event เดิมซ้ำ (FR-003) */
  webhookEventId: string;
  /** ใช้ในเทสต์เพื่อจำลองเวลา; production ใช้ now() ของฐานข้อมูล */
  now?: Date;
};

type IssueRow = {
  outcome: "ok" | "already_linked" | "user_not_found" | "user_inactive";
  expires_at?: string;
};

type RedeemRow = {
  outcome: LinkRedeemOutcome;
  display_name?: string | null;
};

/** สุ่มรหัสใหม่เมื่อ hash ชนกับรหัสที่ยังใช้งานอยู่ (โอกาสน้อยมาก) */
const MAX_ISSUE_ATTEMPTS = 3;

/**
 * ออกหรือต่ออายุรหัสผูก LINE ให้บัญชีที่ล็อกอินอยู่
 *
 * รหัสเก่าที่ยังไม่ถูกใช้จะถูกยกเลิกในฟังก์ชันฐานข้อมูลเดียวกัน
 * ฐานข้อมูลเก็บเฉพาะ hash พร้อม pepper ไม่เคยเห็นรหัสจริง
 */
export async function issueLineLinkCode(
  service: SupabaseClient,
  userId: string,
  pepper: string,
): Promise<IssueLineLinkCodeResult> {
  for (let attempt = 0; attempt < MAX_ISSUE_ATTEMPTS; attempt += 1) {
    const code = generateLinkCode();
    const codeHash = await hashLinkCode(pepper, code);

    const { data, error } = await service.rpc("issue_line_link_code", {
      p_user_id: userId,
      p_code_hash: codeHash,
    });

    if (error) {
      if (error.code === "23505" && attempt < MAX_ISSUE_ATTEMPTS - 1) {
        continue;
      }
      throw error;
    }

    const row = data as IssueRow | null;
    if (!row) throw new Error("issue_line_link_code returned no row");

    if (row.outcome === "ok" && row.expires_at) {
      return { ok: true, code, expiresAt: row.expires_at };
    }

    if (row.outcome === "already_linked") {
      return { ok: false, reason: "already_linked" };
    }
    if (row.outcome === "user_inactive") {
      return { ok: false, reason: "user_inactive" };
    }
    return { ok: false, reason: "user_not_found" };
  }

  throw new Error("สร้างรหัสผูก LINE ไม่สำเร็จ");
}

/**
 * แลกรหัสเป็น hash ที่ฐานข้อมูลเก็บไว้
 *
 * ฐานข้อมูลบังคับใช้ครั้งเดียว หมดอายุ หนึ่ง LINE ต่อหนึ่งบัญชี
 * หนึ่งบัญชีต่อหนึ่ง LINE และจำกัดจำนวนครั้งที่ลอง
 */
export async function redeemLineLinkCode(
  service: SupabaseClient,
  input: RedeemLineLinkInput,
): Promise<LinkRedeemResult> {
  const { data, error } = await service.rpc("redeem_line_link_code", {
    p_line_user_id: input.lineUserId,
    p_code_hash: input.codeHash,
    p_webhook_event_id: input.webhookEventId,
    ...(input.now ? { p_now: input.now.toISOString() } : {}),
  });

  if (error) throw error;

  const row = data as RedeemRow | null;
  if (!row) throw new Error("redeem_line_link_code returned no row");

  return {
    outcome: row.outcome,
    displayName: row.display_name ?? null,
  };
}

/**
 * หา Staff ที่ผูก LINE นี้ไว้และยัง active
 *
 * คืน null สำหรับผู้ส่งที่ไม่รู้จักหรือถูกระงับ ซึ่งหมายถึง "เพิกเฉยทั้งสองทาง"
 */
export async function findLinkedStaff(
  service: SupabaseClient,
  lineUserId: string,
): Promise<LinkedStaff | null> {
  const { data, error } = await service
    .from("users")
    .select("id, display_name, role")
    .eq("line_user_id", lineUserId)
    .eq("status", "active")
    .maybeSingle();

  if (error) throw error;
  if (!data) return null;

  return {
    userId: data.id,
    displayName: data.display_name,
    role: data.role,
  };
}

/**
 * ยกเลิกการเชื่อมและรหัสที่ยังไม่ถูกใช้ของผู้ใช้
 *
 * ใช้โดย Super Admin เท่านั้น (ตรวจสิทธิ์ที่ผู้เรียก)
 */
export async function unlinkLineAccount(
  service: SupabaseClient,
  userId: string,
): Promise<boolean> {
  const { data, error } = await service.rpc("unlink_line_account", {
    p_user_id: userId,
  });

  if (error) throw error;
  return data === true;
}
