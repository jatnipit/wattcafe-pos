import Link from "next/link";

import { navGroup, navLink } from "./styles";

type Role = "staff" | "super_admin";

type NavItem = {
  href: "/" | "/reports" | "/trash" | "/admin" | "/admin/menus";
  label: string;
  superAdminOnly?: boolean;
};

const NAV_ITEMS: NavItem[] = [
  { href: "/", label: "กระดาน" },
  { href: "/reports", label: "รายงาน" },
  { href: "/trash", label: "ถังขยะ" },
  { href: "/admin/menus", label: "จัดการเมนู", superAdminOnly: true },
  { href: "/admin", label: "จัดการบัญชี", superAdminOnly: true },
];

/** เมนูหลักชุดเดียวกันทุกหน้า ซ่อนเฉพาะหน้าปัจจุบันและเมนูของ Super Admin */
export function AppNav({
  role,
  current,
}: {
  role: Role;
  current: NavItem["href"];
}) {
  return (
    <nav className={navGroup} aria-label="เมนูหลัก">
      {NAV_ITEMS.filter(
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
  );
}
