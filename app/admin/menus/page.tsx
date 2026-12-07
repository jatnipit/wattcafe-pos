import { Suspense } from "react";
import { connection } from "next/server";

import { requireSuperAdmin } from "@/src/auth/guards";
import { createServiceClient } from "@/src/db/supabase";
import { listMenuAdminData, type MenuAdminData } from "@/src/menus/admin";
import {
  h1,
  lede,
  loadingText,
  meta,
  noticeWarning,
  pageShellWide,
} from "@/src/ui/styles";
import { AppNav } from "@/src/ui/app-nav";

import { MenuAdmin } from "./menu-admin";

export default function MenuAdminPage() {
  return (
    <main className={pageShellWide}>
      <Suspense fallback={<p className={loadingText}>กำลังโหลด...</p>}>
        <MenuAdminContent />
      </Suspense>
    </main>
  );
}

async function MenuAdminContent() {
  // ต้อง defer ไปตอนมี request จริง เพราะ Supabase auth อ่านเวลาปัจจุบัน
  await connection();

  const viewer = await requireSuperAdmin();

  let data: MenuAdminData;

  try {
    data = await listMenuAdminData(createServiceClient());
  } catch (error) {
    console.error("menu admin load failed", error);
    return (
      <p className={noticeWarning}>
        อ่านข้อมูลเมนูไม่ได้ ตรวจว่าฐานข้อมูลทำงานอยู่และค่าใน .env.local
        ถูกต้อง
      </p>
    );
  }

  return (
    <>
      <header className="flex flex-col gap-4 border-b border-line pb-5">
        <div className="flex flex-col gap-2">
          <h1 className={h1}>จัดการเมนู</h1>
          <p className={meta}>
            เข้าใช้ในชื่อ {viewer.displayName} · Super Admin
          </p>
          <p className={lede}>
            การแก้ไขมีผลกับการจับคำในข้อความถัดไปทันที ไม่ต้อง deploy ·
            ประวัติออเดอร์เก่าไม่เปลี่ยนตาม
          </p>
        </div>
        <AppNav role={viewer.role} current="/admin/menus" />
      </header>

      <MenuAdmin data={data} />
    </>
  );
}
