import type { SupabaseClient } from "@supabase/supabase-js";

import type { AppRole, AppUserStatus } from "@/src/auth/viewer";

export type AppUser = {
  id: string;
  email: string;
  displayName: string;
  role: AppRole;
  status: AppUserStatus;
  createdAt: string;
  /** LINE ที่ผูกไว้ (ADR-0009) */
  lineUserId: string | null;
  lineLinkedAt: string | null;
};

export type NewStaffInput = {
  email: string;
  displayName: string;
};

export class InvalidAccountError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "InvalidAccountError";
  }
}

export class DuplicateAccountError extends Error {
  constructor(message = "อีเมลนี้มีบัญชีอยู่แล้ว") {
    super(message);
    this.name = "DuplicateAccountError";
  }
}

type UserRow = {
  id: string;
  email: string;
  display_name: string;
  role: AppRole;
  status: AppUserStatus;
  created_at: string;
  line_user_id: string | null;
  line_linked_at: string | null;
};

const USER_COLUMNS =
  "id, email, display_name, role, status, created_at, line_user_id, line_linked_at";

function toAppUser(row: UserRow): AppUser {
  return {
    id: row.id,
    email: row.email,
    displayName: row.display_name,
    role: row.role,
    status: row.status,
    createdAt: row.created_at,
    lineUserId: row.line_user_id,
    lineLinkedAt: row.line_linked_at,
  };
}

export function normalizeEmail(value: string): string {
  return value.trim().toLowerCase();
}

export function isValidEmail(value: string): boolean {
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value) && value.length <= 320;
}

export function normalizeDisplayName(value: string): string {
  return value.trim().replace(/\s+/g, " ");
}

/**
 * สร้างบัญชี Staff ล่วงหน้า (ADR-0004, FR-072)
 *
 * สร้าง auth user ที่ยืนยันอีเมลแล้วโดยไม่ส่งอีเมล แล้วสร้างแถวใน public.users
 * บทบาทถูกกำหนดเป็น staff เท่านั้น — Super Admin เพิ่มจากหน้าจอไม่ได้
 * (กู้คืน/เพิ่ม Super Admin ทำผ่าน scripts/grant-super-admin.mjs)
 */
export async function createStaffAccount(
  service: SupabaseClient,
  input: NewStaffInput,
): Promise<AppUser> {
  const email = normalizeEmail(input.email);
  const displayName = normalizeDisplayName(input.displayName);

  if (!isValidEmail(email)) {
    throw new InvalidAccountError("อีเมลไม่ถูกต้อง");
  }

  if (displayName.length === 0 || displayName.length > 80) {
    throw new InvalidAccountError("ชื่อที่แสดงต้องยาว 1–80 ตัวอักษร");
  }

  const { data: created, error: authError } = await service.auth.admin.createUser({
    email,
    email_confirm: true,
  });

  if (authError) {
    if (authError.code === "email_exists" || authError.status === 422) {
      throw new DuplicateAccountError();
    }
    throw authError;
  }

  const { data, error } = await service
    .from("users")
    .insert({
      supabase_user_id: created.user.id,
      email,
      display_name: displayName,
      role: "staff",
      status: "active",
    })
    .select(USER_COLUMNS)
    .single();

  if (error) {
    // ไม่ทิ้ง auth user ที่ไม่มีแถวใน public.users ค้างไว้
    const { error: cleanupError } = await service.auth.admin.deleteUser(
      created.user.id,
    );
    if (cleanupError) {
      console.error("ลบบัญชี auth ที่สร้างไม่สำเร็จ", cleanupError.message);
    }

    if (error.code === "23505") {
      throw new DuplicateAccountError();
    }
    throw error;
  }

  return toAppUser(data as unknown as UserRow);
}

export async function listAppUsers(
  service: SupabaseClient,
): Promise<AppUser[]> {
  const { data, error } = await service
    .from("users")
    .select(USER_COLUMNS)
    .order("created_at", { ascending: true });

  if (error) throw error;

  return ((data ?? []) as unknown as UserRow[]).map(toAppUser);
}

/** คืน null เมื่อไม่พบผู้ใช้ */
export async function setUserStatus(
  service: SupabaseClient,
  userId: string,
  status: AppUserStatus,
): Promise<AppUser | null> {
  const { data, error } = await service
    .from("users")
    .update({ status, updated_at: new Date().toISOString() })
    .eq("id", userId)
    .select(USER_COLUMNS)
    .maybeSingle();

  if (error) throw error;
  if (!data) return null;

  return toAppUser(data as unknown as UserRow);
}
