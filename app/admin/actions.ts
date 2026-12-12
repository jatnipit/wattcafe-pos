"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";

import { requireSuperAdmin } from "@/src/auth/guards";
import { unlinkLineAccount } from "@/src/auth/line-links";
import {
  createStaffAccount,
  DuplicateAccountError,
  InvalidAccountError,
  setUserStatus,
} from "@/src/auth/users";
import { createServiceClient } from "@/src/db/supabase";

const UUID_PATTERN =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export async function createStaffAction(formData: FormData): Promise<void> {
  await requireSuperAdmin();

  try {
    await createStaffAccount(createServiceClient(), {
      email: String(formData.get("email") ?? ""),
      displayName: String(formData.get("displayName") ?? ""),
    });
  } catch (error) {
    if (error instanceof InvalidAccountError) {
      redirect("/admin?error=invalid");
    }
    if (error instanceof DuplicateAccountError) {
      redirect("/admin?error=duplicate");
    }
    throw error;
  }

  revalidatePath("/admin");
  redirect("/admin?ok=created");
}

export async function setUserStatusAction(formData: FormData): Promise<void> {
  const viewer = await requireSuperAdmin();

  const userId = String(formData.get("userId") ?? "");
  const status = formData.get("status") === "suspended" ? "suspended" : "active";

  if (!UUID_PATTERN.test(userId)) {
    redirect("/admin?error=invalid");
  }

  if (userId === viewer.id && status === "suspended") {
    redirect("/admin?error=self");
  }

  const updated = await setUserStatus(createServiceClient(), userId, status);

  if (!updated) {
    redirect("/admin?error=missing");
  }

  revalidatePath("/admin");
  redirect("/admin?ok=updated");
}

/** Super Admin ยกเลิกการเชื่อม LINE ของบัญชีหนึ่ง (ADR-0009) */
export async function unlinkLineAction(formData: FormData): Promise<void> {
  await requireSuperAdmin();

  const userId = String(formData.get("userId") ?? "");

  if (!UUID_PATTERN.test(userId)) {
    redirect("/admin?error=invalid");
  }

  const found = await unlinkLineAccount(createServiceClient(), userId);

  if (!found) {
    redirect("/admin?error=missing");
  }

  revalidatePath("/admin");
  redirect("/admin?ok=unlinked");
}
