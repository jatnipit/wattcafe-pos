import Link from "next/link";
import { Suspense } from "react";
import { connection } from "next/server";

import { requireSuperAdmin } from "@/src/auth/guards";
import { listAppUsers, type AppUser } from "@/src/auth/users";
import { createServiceClient } from "@/src/db/supabase";

import { createStaffAction, setUserStatusAction } from "./actions";

const createdFormat = new Intl.DateTimeFormat("th-TH", {
  timeZone: "Asia/Bangkok",
  day: "numeric",
  month: "short",
  year: "numeric",
});

const NOTICES: Record<string, string> = {
  "ok=created": "เพิ่มบัญชี Staff แล้ว ให้เจ้าของอีเมลนั้นล็อกอินด้วย Google ได้เลย",
  "ok=updated": "อัปเดตสถานะบัญชีแล้ว",
  "error=invalid": "ข้อมูลไม่ถูกต้อง ตรวจอีเมลและชื่อที่แสดงอีกครั้ง",
  "error=duplicate": "อีเมลนี้มีบัญชีอยู่แล้ว",
  "error=self": "ระงับบัญชีของตัวเองไม่ได้",
  "error=missing": "ไม่พบบัญชีที่ต้องการแก้ไข",
};

function noticeKey(params: Record<string, string | string[] | undefined>) {
  if (typeof params.ok === "string") return `ok=${params.ok}`;
  if (typeof params.error === "string") return `error=${params.error}`;
  return null;
}

export default function AdminPage({ searchParams }: PageProps<"/admin">) {
  return (
    <main className="mx-auto flex w-full max-w-3xl flex-1 flex-col gap-6 px-6 py-10">
      <Suspense
        fallback={<p className="text-sm text-zinc-500">กำลังตรวจสอบสิทธิ์...</p>}
      >
        <AdminContent searchParams={searchParams} />
      </Suspense>
    </main>
  );
}

async function AdminContent({
  searchParams,
}: Pick<PageProps<"/admin">, "searchParams">) {
  // ต้อง defer ไปตอนมี request จริง: Supabase auth client อ่าน Date.now()
  // เพื่อตรวจอายุ token ซึ่งเป็น sync IO ที่ prerender ไม่ได้
  await connection();

  const viewer = await requireSuperAdmin();
  const users = await listAppUsers(createServiceClient());
  const params = await searchParams;
  const key = noticeKey(params);
  const notice = key ? NOTICES[key] : undefined;

  return (
    <>
      <header className="flex flex-col gap-2">
        <div className="flex flex-wrap items-baseline justify-between gap-2">
          <h1 className="text-2xl font-semibold text-zinc-900 dark:text-zinc-50">
            จัดการบัญชี
          </h1>
          <nav className="flex items-center gap-3 text-sm">
            <Link className="underline" href="/admin/menus">
              จัดการเมนู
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
      </header>

      {notice ? (
        <p
          role="status"
          className="rounded-lg border border-zinc-200 px-4 py-3 text-sm text-zinc-700 dark:border-zinc-800 dark:text-zinc-300"
        >
          {notice}
        </p>
      ) : null}

      <section className="flex flex-col gap-3">
        <h2 className="text-lg font-semibold text-zinc-900 dark:text-zinc-50">
          เพิ่มบัญชี Staff
        </h2>
        <p className="text-sm text-zinc-600 dark:text-zinc-400">
          ระบบไม่ส่งอีเมลใด ๆ ให้แจ้งเจ้าของอีเมลให้ล็อกอินด้วย Google เอง
          บทบาท Super Admin เพิ่มจากหน้านี้ไม่ได้
        </p>
        <form
          action={createStaffAction}
          className="flex flex-col gap-3 rounded-lg border border-zinc-200 p-4 dark:border-zinc-800"
        >
          <label className="flex flex-col gap-1 text-sm">
            <span className="font-medium">อีเมล Google</span>
            <input
              suppressHydrationWarning
              name="email"
              type="email"
              required
              autoComplete="off"
              className="rounded-md border border-zinc-300 px-3 py-2 text-sm dark:border-zinc-700 dark:bg-zinc-900"
            />
          </label>
          <label className="flex flex-col gap-1 text-sm">
            <span className="font-medium">ชื่อที่แสดงบนกระดาน</span>
            <input
              suppressHydrationWarning
              name="displayName"
              type="text"
              required
              maxLength={80}
              className="rounded-md border border-zinc-300 px-3 py-2 text-sm dark:border-zinc-700 dark:bg-zinc-900"
            />
          </label>
          <button
            suppressHydrationWarning
            type="submit"
            className="self-start rounded-lg bg-zinc-900 px-4 py-2 text-sm font-medium text-white hover:bg-zinc-700 dark:bg-zinc-50 dark:text-zinc-900 dark:hover:bg-zinc-300"
          >
            เพิ่มบัญชี Staff
          </button>
        </form>
      </section>

      <section className="flex flex-col gap-3">
        <h2 className="text-lg font-semibold text-zinc-900 dark:text-zinc-50">
          บัญชีทั้งหมด ({users.length})
        </h2>

        {users.length === 0 ? (
          <p className="rounded-lg border border-zinc-200 px-4 py-6 text-center text-sm text-zinc-500 dark:border-zinc-800">
            ยังไม่มีบัญชี
          </p>
        ) : (
          <ul className="flex flex-col gap-3">
            {users.map((user) => (
              <UserCard
                key={user.id}
                user={user}
                isSelf={user.id === viewer.id}
              />
            ))}
          </ul>
        )}
      </section>
    </>
  );
}

function UserCard({ user, isSelf }: { user: AppUser; isSelf: boolean }) {
  const nextStatus = user.status === "active" ? "suspended" : "active";

  return (
    <li className="flex flex-col gap-3 rounded-lg border border-zinc-200 px-4 py-3 dark:border-zinc-800">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <div className="flex flex-col">
          <span className="text-sm font-medium text-zinc-900 dark:text-zinc-50">
            {user.displayName}
            {isSelf ? " (คุณ)" : ""}
          </span>
          <span className="text-xs text-zinc-500">{user.email}</span>
        </div>
        <div className="flex items-center gap-2 text-xs">
          <span className="rounded-full border border-zinc-300 px-2 py-0.5 dark:border-zinc-700">
            {user.role === "super_admin" ? "Super Admin" : "Staff"}
          </span>
          <span
            className={
              user.status === "active"
                ? "rounded-full bg-emerald-100 px-2 py-0.5 text-emerald-900"
                : "rounded-full bg-amber-100 px-2 py-0.5 text-amber-900"
            }
          >
            {user.status === "active" ? "ใช้งาน" : "ระงับ"}
          </span>
        </div>
      </div>

      <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-zinc-500">
        <span>เพิ่มเมื่อ {createdFormat.format(new Date(user.createdAt))}</span>

        <form action={setUserStatusAction}>
          <input type="hidden" name="userId" value={user.id} />
          <input type="hidden" name="status" value={nextStatus} />
          <button
            suppressHydrationWarning
            type="submit"
            disabled={isSelf && nextStatus === "suspended"}
            className="rounded-md border border-zinc-300 px-3 py-1.5 text-xs font-medium hover:bg-zinc-100 disabled:cursor-not-allowed disabled:opacity-40 dark:border-zinc-700 dark:hover:bg-zinc-900"
          >
            {nextStatus === "suspended" ? "ระงับบัญชี" : "เปิดใช้งาน"}
          </button>
        </form>
      </div>
    </li>
  );
}
