/**
 * คลาส UI กลางของทั้งแอป
 *
 * รวมไว้ที่เดียวเพื่อให้ทุกหน้าใช้ภาษาเดียวกัน: ปุ่มสูงอย่างน้อย 48px,
 * ตัวอักษรไทยอ่านง่าย, ขอบบาง ไม่มีเงา และสีส้มใช้เฉพาะสิ่งที่ต้องลงมือ
 */

/**
 * หน้าเว็บทั่วไป — เผื่อที่ด้านล่างบนมือถือให้ bottom tabs ไม่ทับเนื้อหา
 * (`md` ขึ้นไปไม่มี bottom tabs จึงกลับไปใช้ระยะเดิม)
 */
export const pageShell =
  "mx-auto flex w-full max-w-3xl flex-1 flex-col gap-6 px-4 pt-8 pb-28 sm:px-6 sm:pt-10 md:pb-10";

export const pageShellWide =
  "mx-auto flex w-full max-w-5xl flex-1 flex-col gap-6 px-4 pt-8 pb-28 sm:px-6 sm:pt-10 md:pb-10";

/** หน้ารายละเอียดออเดอร์ — มี sticky action bar จนถึง `lg` */
export const pageShellDetail =
  "mx-auto flex w-full max-w-5xl flex-1 flex-col gap-6 px-4 pt-8 pb-36 sm:px-6 sm:pt-10 lg:pb-10";

export const pageShellNarrow =
  "mx-auto flex w-full max-w-md flex-1 flex-col justify-center gap-6 px-5 py-10";

export const h1 = "text-3xl font-bold leading-tight text-ink";
export const h2 = "text-xl font-semibold leading-snug text-ink";
export const h3 = "text-base font-semibold text-ink";

export const lede = "text-base text-ink-muted";
export const meta = "text-sm text-ink-muted";
export const metaSoft = "text-sm text-ink-soft";

export const navGroup = "flex flex-wrap items-center gap-2";
export const navLink =
  "inline-flex min-h-12 items-center justify-center rounded-xl border border-line bg-surface px-4 text-base font-medium text-ink hover:bg-surface-muted";

export const card = "rounded-xl border border-line bg-surface p-4 sm:p-5";
export const cardMuted =
  "rounded-xl border border-line bg-surface-muted p-4 sm:p-5";
export const cardList = "flex flex-col gap-4";

export const buttonBase =
  "inline-flex min-h-12 items-center justify-center gap-2 rounded-xl px-5 text-base font-semibold transition-colors disabled:cursor-not-allowed disabled:opacity-50";
export const buttonPrimary = `${buttonBase} bg-brand text-white hover:bg-brand-strong`;
export const buttonSecondary = `${buttonBase} border border-line bg-surface text-ink hover:bg-surface-muted`;
export const buttonDanger = `${buttonBase} border border-danger-line bg-surface text-danger hover:bg-danger-soft`;

export const buttonCompactBase =
  "inline-flex min-h-11 items-center justify-center gap-1.5 whitespace-nowrap rounded-lg px-3 text-sm font-medium transition-colors disabled:cursor-not-allowed disabled:opacity-50";
export const buttonPrimaryCompact = `${buttonCompactBase} bg-brand text-white hover:bg-brand-strong`;
export const buttonSecondaryCompact = `${buttonCompactBase} border border-line bg-surface text-ink hover:bg-surface-muted`;
export const buttonDangerCompact = `${buttonCompactBase} border border-danger-line bg-surface text-danger hover:bg-danger-soft`;

export const input =
  "min-h-12 w-full rounded-xl border border-line bg-surface px-3.5 text-base text-ink placeholder:text-ink-soft disabled:bg-surface-muted disabled:text-ink-muted";
export const textarea = `${input} py-3`;
export const select = input;
export const fieldLabel = "text-base font-medium text-ink";
export const checkbox = "h-5 w-5 rounded border-line accent-brand";

export const badgeBase =
  "inline-flex items-center rounded-full px-3 py-1 text-sm font-medium";
export const badgeNeutral = `${badgeBase} bg-surface-muted text-ink-muted`;
export const badgeBrand = `${badgeBase} bg-brand-soft text-brand-ink`;
export const badgeSuccess = `${badgeBase} bg-success-soft text-success`;
export const badgeWarning = `${badgeBase} bg-warning-soft text-warning`;
export const badgeDanger = `${badgeBase} bg-danger-soft text-danger`;

export const noticeBase = "rounded-xl border px-4 py-3 text-base";
export const noticeInfo = `${noticeBase} border-line bg-surface text-ink`;
export const noticeSuccess = `${noticeBase} border-success/30 bg-success-soft text-success`;
export const noticeWarning = `${noticeBase} border-warning/40 bg-warning-soft text-warning`;
export const noticeDanger = `${noticeBase} border-danger-line bg-danger-soft text-danger`;

export const emptyState =
  "rounded-xl border border-dashed border-line bg-surface px-4 py-8 text-center text-base text-ink-muted";
export const loadingText = "text-base text-ink-muted";

export const messageBody =
  "whitespace-pre-wrap text-xl font-medium leading-relaxed text-ink";
export const messageTime = "mt-1.5 block text-base font-medium text-ink-muted";

export const orderNumber =
  "font-mono text-sm text-ink-muted underline decoration-line underline-offset-4 hover:text-brand-ink";
export const totalText = "text-xl font-bold text-ink";
export const sectionDivider =
  "border-t border-dashed border-line pt-3";

export const choiceCard =
  "relative flex min-h-12 cursor-pointer items-center justify-center rounded-xl border border-line bg-surface px-4 text-base font-medium text-ink has-[:checked]:border-brand has-[:checked]:bg-brand-soft has-[:checked]:text-brand-ink has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-offset-2 has-[:focus-visible]:outline-brand-strong has-[:disabled]:cursor-not-allowed has-[:disabled]:opacity-60";

/** ป้ายสถานะออเดอร์ใช้สีเดียวกันทุกหน้า */
export function orderStatusBadgeClass(status: string): string {
  switch (status) {
    case "received":
      return badgeBrand;
    case "delivering":
      return badgeWarning;
    case "delivered":
      return badgeSuccess;
    case "cancelled":
      return badgeDanger;
    default:
      return badgeNeutral;
  }
}

/** ป้ายสถานะการชำระเงิน */
export function paymentStatusBadgeClass(status: string): string {
  if (status === "paid") return badgeSuccess;
  return badgeWarning;
}
