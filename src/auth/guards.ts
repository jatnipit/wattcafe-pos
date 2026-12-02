import { redirect } from "next/navigation";

import { loadViewer, type Viewer } from "@/src/auth/viewer";

/**
 * ใช้ในหน้าจอและ Server Action: ไม่มี session → /login,
 * มี session แต่ไม่มีบัญชีหรือถูกระงับ → /unauthorized
 */
export async function requireViewer(): Promise<Viewer> {
  const lookup = await loadViewer();

  if (lookup.kind === "anonymous") {
    redirect("/login");
  }

  if (lookup.kind === "unregistered" || lookup.viewer.status !== "active") {
    redirect("/unauthorized");
  }

  return lookup.viewer;
}

export async function requireSuperAdmin(): Promise<Viewer> {
  const viewer = await requireViewer();

  if (viewer.role !== "super_admin") {
    redirect("/unauthorized");
  }

  return viewer;
}
