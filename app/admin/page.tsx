import { Suspense } from "react";
import { connection } from "next/server";

import { requireSuperAdmin } from "@/src/auth/guards";
import { listAppUsers, type AppUser } from "@/src/auth/users";
import { createServiceClient } from "@/src/db/supabase";
import {
  badgeNeutral,
  badgeSuccess,
  badgeWarning,
  buttonDangerCompact,
  buttonPrimary,
  buttonSecondaryCompact,
  card,
  cardList,
  emptyState,
  fieldLabel,
  h1,
  h2,
  input,
  lede,
  loadingText,
  meta,
  noticeInfo,
  pageShell,
} from "@/src/ui/styles";
import { AppNav } from "@/src/ui/app-nav";

import { createStaffAction, setUserStatusAction, unlinkLineAction } from "./actions";

const createdFormat = new Intl.DateTimeFormat("th-TH", {
  timeZone: "Asia/Bangkok",
  day: "numeric",
  month: "short",
  year: "numeric",
});

const NOTICES: Record<string, string> = {
  "ok=created": "เพิ่มบัญชี Staff แล้ว ให้เจ้าของอีเมลนั้นล็อกอินด้วย Google ได้เลย",
  "ok=updated": "อัปเดตสถานะบัญชีแล้ว",
  "ok=unlinked": "ยกเลิกการเชื่อม LINE แล้ว บัญชีนั้นต้องสร้างรหัสและผูกใหม่",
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
    <main className={pageShell}>
      <Suspense fallback={<p className={loadingText}>กำลังตรวจสอบสิทธิ์...</p>}>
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
      <header className="flex flex-col gap-4 border-b border-line pb-5">
        <div className="flex flex-col gap-2">
          <h1 className={h1}>จัดการบัญชี</h1>
          <p className={meta}>
            เข้าใช้ในชื่อ {viewer.displayName} · Super Admin
          </p>
        </div>
        <AppNav role={viewer.role} current="/admin" />
      </header>

      {notice ? (
        <p role="status" className={noticeInfo}>
          {notice}
        </p>
      ) : null}

      <section className="flex flex-col gap-3">
        <h2 className={h2}>เพิ่มบัญชี Staff</h2>
        <p className={lede}>
          ระบบไม่ส่งอีเมลใด ๆ ให้แจ้งเจ้าของอีเมลให้ล็อกอินด้วย Google เอง
          บทบาท Super Admin เพิ่มจากหน้านี้ไม่ได้
        </p>
        <form
          action={createStaffAction}
          className={`${card} flex flex-col gap-4`}
        >
          <label className="flex flex-col gap-1.5">
            <span className={fieldLabel}>อีเมล Google</span>
            <input
              suppressHydrationWarning
              name="email"
              type="email"
              required
              autoComplete="off"
              className={input}
            />
          </label>
          <label className="flex flex-col gap-1.5">
            <span className={fieldLabel}>ชื่อที่แสดงบนกระดาน</span>
            <input
              suppressHydrationWarning
              name="displayName"
              type="text"
              required
              maxLength={80}
              className={input}
            />
          </label>
          <button
            suppressHydrationWarning
            type="submit"
            className={`${buttonPrimary} w-full sm:w-auto`}
          >
            เพิ่มบัญชี Staff
          </button>
        </form>
      </section>

      <section className="flex flex-col gap-3">
        <h2 className={h2}>บัญชีทั้งหมด ({users.length})</h2>

        {users.length === 0 ? (
          <p className={emptyState}>ยังไม่มีบัญชี</p>
        ) : (
          <ul className={cardList}>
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
    <li className={`${card} flex flex-col gap-3`}>
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div className="flex flex-col gap-0.5">
          <span className="text-base font-semibold text-ink">
            {user.displayName}
            {isSelf ? " (คุณ)" : ""}
          </span>
          <span className={meta}>{user.email}</span>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <span className={badgeNeutral}>
            {user.role === "super_admin" ? "Super Admin" : "Staff"}
          </span>
          <span
            className={
              user.status === "active" ? badgeSuccess : badgeWarning
            }
          >
            {user.status === "active" ? "ใช้งาน" : "ระงับ"}
          </span>
          <span
            className={user.lineUserId ? badgeSuccess : badgeNeutral}
          >
            {user.lineUserId ? "ผูก LINE แล้ว" : "ยังไม่ผูก LINE"}
          </span>
        </div>
      </div>

      <div className="flex flex-wrap items-center justify-between gap-3 border-t border-line pt-3">
        <span className={meta}>
          เพิ่มเมื่อ {createdFormat.format(new Date(user.createdAt))}
          {user.lineLinkedAt
            ? ` · ผูก LINE ${createdFormat.format(new Date(user.lineLinkedAt))}`
            : ""}
        </span>

        <div className="flex flex-wrap items-center gap-2">
          {user.lineUserId ? (
            <form action={unlinkLineAction}>
              <input type="hidden" name="userId" value={user.id} />
              <button
                suppressHydrationWarning
                type="submit"
                className={buttonDangerCompact}
              >
                ยกเลิกการเชื่อม LINE
              </button>
            </form>
          ) : null}

          <form action={setUserStatusAction}>
            <input type="hidden" name="userId" value={user.id} />
            <input type="hidden" name="status" value={nextStatus} />
            <button
              suppressHydrationWarning
              type="submit"
              disabled={isSelf && nextStatus === "suspended"}
              className={
                nextStatus === "suspended"
                  ? buttonDangerCompact
                  : buttonSecondaryCompact
              }
            >
              {nextStatus === "suspended" ? "ระงับบัญชี" : "เปิดใช้งาน"}
            </button>
          </form>
        </div>
      </div>
    </li>
  );
}
