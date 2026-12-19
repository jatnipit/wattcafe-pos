"use client";

import Link from "next/link";
import { useEffect, useRef, useState } from "react";

import { buttonSecondary, meta, navGroup, navLink } from "./styles";

type Role = "staff" | "super_admin";

type NavHref =
  | "/"
  | "/reports"
  | "/trash"
  | "/admin"
  | "/admin/menus"
  | "/account/line";

type DesktopItem = {
  href: NavHref;
  label: string;
  superAdminOnly?: boolean;
};

const DESKTOP_ITEMS: DesktopItem[] = [
  { href: "/", label: "กระดาน" },
  { href: "/reports", label: "รายงาน" },
  { href: "/trash", label: "ถังขยะ" },
  { href: "/account/line", label: "ผูก LINE" },
  { href: "/admin/menus", label: "จัดการเมนู", superAdminOnly: true },
  { href: "/admin", label: "จัดการบัญชี", superAdminOnly: true },
];

type Tab = {
  href: "/" | "/reports" | "/trash";
  label: string;
  icon: IconName;
};

const TABS: Tab[] = [
  { href: "/", label: "กระดาน", icon: "board" },
  { href: "/reports", label: "รายงาน", icon: "reports" },
  { href: "/trash", label: "ถังขยะ", icon: "trash" },
];

type IconName = "board" | "reports" | "trash" | "manage";

/**
 * เมนูหลักของทั้งแอป
 *
 * - `md` ขึ้นไป: แถบเมนูด้านบนเหมือนเดิม (ซ่อนหน้าปัจจุบัน)
 * - มือถือ: bottom tabs 3 แท็บสำหรับ Staff, 4 แท็บสำหรับ Super Admin
 *   โดยแท็บ "จัดการ" เปิด sheet ให้เลือกเมนูหรือบัญชี
 *   ส่วน "ออกจากระบบ" ยังอยู่ในหัวหน้าเพื่อไม่ให้ปนกับแท็บนำทาง
 */
export function AppNav({
  role,
  current,
}: {
  role: Role;
  current: NavHref;
}) {
  const [sheetOpen, setSheetOpen] = useState(false);
  const manageActive = current === "/admin" || current === "/admin/menus";

  return (
    <>
      <nav className={`${navGroup} hidden md:flex`} aria-label="เมนูหลัก">
        {DESKTOP_ITEMS.filter(
          (item) =>
            item.href !== current &&
            (!item.superAdminOnly || role === "super_admin"),
        ).map((item) => (
          <Link key={item.href} className={navLink} href={item.href}>
            {item.label}
          </Link>
        ))}
        <form action="/auth/logout" method="post">
          <button suppressHydrationWarning type="submit" className={navLink}>
            ออกจากระบบ
          </button>
        </form>
      </nav>

      <div className="flex items-center gap-2 md:hidden">
        <Link href="/account/line" className={navLink}>
          ผูก LINE
        </Link>
        <form action="/auth/logout" method="post">
          <button suppressHydrationWarning type="submit" className={navLink}>
            ออกจากระบบ
          </button>
        </form>
      </div>

      <nav
        suppressHydrationWarning
        aria-label="เมนูหลัก"
        className="fixed inset-x-0 bottom-0 z-30 border-t border-line bg-surface/95 backdrop-blur md:hidden"
      >
        <ul className="mx-auto flex w-full max-w-3xl pb-[env(safe-area-inset-bottom)]">
          {TABS.map((tab) => (
            <li key={tab.href} className="flex-1">
              <TabLink
                href={tab.href}
                label={tab.label}
                icon={tab.icon}
                active={current === tab.href}
              />
            </li>
          ))}

          {role === "super_admin" ? (
            <li className="flex-1">
              <button
                suppressHydrationWarning
                type="button"
                aria-haspopup="dialog"
                aria-expanded={sheetOpen}
                onClick={() => setSheetOpen(true)}
                className={tabClass(manageActive)}
              >
                <TabIcon name="manage" />
                <span>จัดการ</span>
                {manageActive ? <ActiveRail /> : null}
              </button>
            </li>
          ) : null}
        </ul>
      </nav>

      <ManageSheet
        open={sheetOpen}
        onClose={() => setSheetOpen(false)}
        current={current}
      />
    </>
  );
}

function TabLink({
  href,
  label,
  icon,
  active,
}: {
  href: Tab["href"];
  label: string;
  icon: IconName;
  active: boolean;
}) {
  return (
    <Link
      href={href}
      aria-current={active ? "page" : undefined}
      className={tabClass(active)}
    >
      <TabIcon name={icon} />
      <span>{label}</span>
      {active ? <ActiveRail /> : null}
    </Link>
  );
}

function tabClass(active: boolean): string {
  return `relative flex min-h-14 w-full flex-col items-center justify-center gap-0.5 px-2 text-xs font-medium ${
    active ? "text-brand-ink" : "text-ink-muted"
  }`;
}

/** ขีดบนแท็บปัจจุบัน — ไม่สื่อสถานะด้วยสีอย่างเดียว */
function ActiveRail() {
  return (
    <span
      aria-hidden="true"
      className="absolute inset-x-4 top-0 h-0.5 rounded-full bg-brand"
    />
  );
}

function TabIcon({ name }: { name: IconName }) {
  const props = {
    viewBox: "0 0 24 24",
    fill: "none",
    stroke: "currentColor",
    strokeWidth: 1.8,
    strokeLinecap: "round" as const,
    strokeLinejoin: "round" as const,
    "aria-hidden": true,
    className: "h-6 w-6",
  };

  if (name === "reports") {
    return (
      <svg {...props}>
        <path d="M5 20V10M12 20V4M19 20v-7" />
      </svg>
    );
  }

  if (name === "trash") {
    return (
      <svg {...props}>
        <path d="M4 7h16M9 7V4h6v3M7 7l1 13h8l1-13" />
      </svg>
    );
  }

  if (name === "manage") {
    return (
      <svg {...props}>
        <rect x="4" y="4" width="6" height="6" rx="1.5" />
        <rect x="14" y="4" width="6" height="6" rx="1.5" />
        <rect x="4" y="14" width="6" height="6" rx="1.5" />
        <rect x="14" y="14" width="6" height="6" rx="1.5" />
      </svg>
    );
  }

  return (
    <svg {...props}>
      <path d="M4 6h16M4 12h16M4 18h10" />
    </svg>
  );
}

function ManageSheet({
  open,
  onClose,
  current,
}: {
  open: boolean;
  onClose: () => void;
  current: NavHref;
}) {
  const ref = useRef<HTMLDialogElement>(null);

  useEffect(() => {
    const dialog = ref.current;
    if (!dialog) return;

    if (open && !dialog.open) dialog.showModal();
    if (!open && dialog.open) dialog.close();
  }, [open]);

  return (
    <dialog
      ref={ref}
      aria-label="จัดการ"
      onCancel={(event) => {
        event.preventDefault();
        onClose();
      }}
      onClick={(event) => {
        if (event.target === ref.current) onClose();
      }}
      className="m-0 mt-auto w-full max-w-none rounded-t-2xl border-t border-line bg-surface p-0 text-ink backdrop:bg-ink/40 sm:mx-auto sm:mb-4 sm:max-w-md sm:rounded-2xl sm:border"
    >
      <div className="mx-auto flex w-full max-w-3xl flex-col gap-2 p-4 pb-[calc(1rem_+_env(safe-area-inset-bottom))]">
        <p className={meta}>จัดการ</p>

        <SheetLink
          href="/admin/menus"
          label="จัดการเมนู"
          hint="ชื่อเมนู ราคา และการเปิดขาย"
          active={current === "/admin/menus"}
          onNavigate={onClose}
        />
        <SheetLink
          href="/admin"
          label="จัดการบัญชี"
          hint="เพิ่ม Staff และระงับการใช้งาน"
          active={current === "/admin"}
          onNavigate={onClose}
        />

        <button
          suppressHydrationWarning
          type="button"
          onClick={onClose}
          className={`${buttonSecondary} mt-1`}
        >
          ปิด
        </button>
      </div>
    </dialog>
  );
}

function SheetLink({
  href,
  label,
  hint,
  active,
  onNavigate,
}: {
  href: "/admin" | "/admin/menus";
  label: string;
  hint: string;
  active: boolean;
  onNavigate: () => void;
}) {
  return (
    <Link
      href={href}
      onClick={onNavigate}
      aria-current={active ? "page" : undefined}
      className={`flex min-h-14 flex-col justify-center rounded-xl border px-4 py-2 ${
        active
          ? "border-brand bg-brand-soft text-brand-ink"
          : "border-line bg-surface text-ink hover:bg-surface-muted"
      }`}
    >
      <span className="text-base font-semibold">{label}</span>
      <span className="text-sm text-ink-muted">{hint}</span>
    </Link>
  );
}
