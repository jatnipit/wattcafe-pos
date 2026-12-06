import Link from "next/link";
import { Suspense } from "react";
import { connection } from "next/server";

import { requireSuperAdmin } from "@/src/auth/guards";
import { createServiceClient } from "@/src/db/supabase";
import { listMenuAdminData, type MenuAdminData } from "@/src/menus/admin";

import { MenuAdmin } from "./menu-admin";

export default function MenuAdminPage() {
  return (
    <main className="mx-auto flex w-full max-w-4xl flex-1 flex-col gap-6 px-4 py-8 sm:px-6 sm:py-10">
      <Suspense
        fallback={<p className="text-sm text-zinc-500">กำลังโหลด...</p>}
      >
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
      <p className="rounded-lg border border-amber-300 bg-amber-50 px-4 py-3 text-sm text-amber-900">
        อ่านข้อมูลเมนูไม่ได้ ตรวจว่าฐานข้อมูลทำงานอยู่และค่าใน .env.local
        ถูกต้อง
      </p>
    );
  }

  return (
    <>
      <header className="flex flex-col gap-2">
        <div className="flex flex-wrap items-baseline justify-between gap-2">
          <h1 className="text-2xl font-semibold text-zinc-900 dark:text-zinc-50">
            จัดการเมนู
          </h1>
          <nav className="flex items-center gap-3 text-sm">
            <Link className="underline" href="/admin">
              จัดการบัญชี
            </Link>
            <Link className="underline" href="/">
              กลับไปกระดาน
            </Link>
            <form action="/auth/logout" method="post">
              <button suppressHydrationWarning type="submit" className="underline">
                ออกจากระบบ
              </button>
            </form>
          </nav>
        </div>
        <p className="text-sm text-zinc-600 dark:text-zinc-400">
          เข้าใช้ในชื่อ {viewer.displayName} · Super Admin
        </p>
        <p className="text-xs text-zinc-500">
          การแก้ไขมีผลกับการจับคำในข้อความถัดไปทันที ไม่ต้อง deploy ·
          ประวัติออเดอร์เก่าไม่เปลี่ยนตาม
        </p>
      </header>

      <MenuAdmin data={data} />
    </>
  );
}
