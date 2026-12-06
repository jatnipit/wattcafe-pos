import Link from "next/link";
import { Suspense } from "react";
import { connection } from "next/server";

import { requireViewer } from "@/src/auth/guards";
import { createServiceClient } from "@/src/db/supabase";
import {
  formatMoney,
  formatTimestamp,
  orderStatusLabels,
  paymentMethodLabels,
  paymentStatusLabels,
} from "@/src/orders/format";
import {
  bangkokDayRange,
  getDailyReport,
  isReportStatus,
  reportStatuses,
  todayInBangkok,
  type DailyReport,
  type ReportOrder,
} from "@/src/reports/daily";

const thaiDateFormat = new Intl.DateTimeFormat("th-TH", {
  timeZone: "Asia/Bangkok",
  weekday: "long",
  day: "numeric",
  month: "long",
  year: "numeric",
});

const inputClass =
  "rounded-md border border-zinc-300 bg-white px-3 py-2 text-sm dark:border-zinc-700 dark:bg-zinc-900";

function formatReportDate(date: string): string {
  return thaiDateFormat.format(new Date(`${date}T00:00:00+07:00`));
}

export default function ReportsPage({
  searchParams,
}: PageProps<"/reports">) {
  return (
    <main className="mx-auto flex w-full max-w-4xl flex-1 flex-col gap-6 px-4 py-8 sm:px-6 sm:py-10">
      <Suspense
        fallback={<p className="text-sm text-zinc-500">กำลังโหลด...</p>}
      >
        <ReportContent searchParams={searchParams} />
      </Suspense>
    </main>
  );
}

async function ReportContent({
  searchParams,
}: Pick<PageProps<"/reports">, "searchParams">) {
  // ต้อง defer ไปตอนมี request จริง เพราะ Supabase auth อ่านเวลาปัจจุบัน
  await connection();

  const viewer = await requireViewer();
  const params = await searchParams;

  const rawDate = typeof params.date === "string" ? params.date.trim() : "";
  const requestedDate = rawDate || todayInBangkok();
  const dateIsValid = bangkokDayRange(requestedDate) !== null;
  const date = dateIsValid ? requestedDate : todayInBangkok();

  const rawStatus = typeof params.status === "string" ? params.status.trim() : "";
  const status = isReportStatus(rawStatus) ? rawStatus : null;

  let report: DailyReport;

  try {
    report = await getDailyReport(createServiceClient(), { date, status });
  } catch (error) {
    console.error("daily report load failed", error);
    return (
      <p className="rounded-lg border border-amber-300 bg-amber-50 px-4 py-3 text-sm text-amber-900">
        อ่านรายงานไม่ได้ ตรวจว่าฐานข้อมูลทำงานอยู่และค่าใน .env.local ถูกต้อง
      </p>
    );
  }

  const headingStatus = status
    ? (orderStatusLabels[status] ?? status)
    : "ทุกสถานะ";

  return (
    <>
      <header className="flex flex-col gap-2">
        <div className="flex flex-wrap items-baseline justify-between gap-2">
          <h1 className="text-2xl font-semibold text-zinc-900 dark:text-zinc-50">
            รายงานยอดขาย
          </h1>
          <nav className="flex items-center gap-3 text-sm">
            <Link className="underline" href="/">
              กลับไปกระดาน
            </Link>
            <Link className="underline" href="/trash">
              ถังขยะ
            </Link>
            <form action="/auth/logout" method="post">
              <button suppressHydrationWarning type="submit" className="underline">
                ออกจากระบบ
              </button>
            </form>
          </nav>
        </div>
        <p className="text-sm text-zinc-600 dark:text-zinc-400">
          เข้าใช้ในชื่อ {viewer.displayName} ·{" "}
          {viewer.role === "super_admin" ? "Super Admin" : "Staff"}
        </p>
      </header>

      <p
        role="note"
        className="rounded-lg border border-amber-300 bg-amber-50 px-4 py-3 text-sm text-amber-900 dark:border-amber-900 dark:bg-amber-950 dark:text-amber-200"
      >
        <strong>ตัวเลขคร่าว ๆ</strong> — ยอดนี้คิดจากราคาที่จับได้และ snapshot
        ตอนยืนยันออเดอร์ ไม่ใช่บัญชีที่ตรวจสอบแล้ว
        การแก้ราคาเมนูภายหลังไม่เปลี่ยนยอดของออเดอร์เก่า
      </p>

      {!dateIsValid ? (
        <p
          role="status"
          className="rounded-lg border border-red-300 bg-red-50 px-4 py-3 text-sm text-red-800 dark:border-red-900 dark:bg-red-950 dark:text-red-200"
        >
          วันที่ในลิงก์ไม่ถูกต้อง จึงแสดงของวันนี้แทน
        </p>
      ) : null}

      <form
        method="get"
        action="/reports"
        className="flex flex-wrap items-end gap-3 rounded-lg border border-zinc-200 p-4 dark:border-zinc-800"
      >
        <label className="flex flex-col gap-1 text-sm">
          <span className="font-medium">วันที่ (Asia/Bangkok)</span>
          <input
            suppressHydrationWarning
            type="date"
            name="date"
            defaultValue={date}
            className={inputClass}
          />
        </label>

        <label className="flex flex-col gap-1 text-sm">
          <span className="font-medium">สถานะ</span>
          <select
            suppressHydrationWarning
            name="status"
            defaultValue={status ?? ""}
            className={inputClass}
          >
            <option value="">ทุกสถานะ</option>
            {reportStatuses.map((value) => (
              <option key={value} value={value}>
                {orderStatusLabels[value] ?? value}
              </option>
            ))}
          </select>
        </label>

        <button
          suppressHydrationWarning
          type="submit"
          className="rounded-lg bg-zinc-900 px-4 py-2 text-sm font-medium text-white hover:bg-zinc-700 dark:bg-zinc-50 dark:text-zinc-900 dark:hover:bg-zinc-300"
        >
          ดูรายงาน
        </button>
      </form>

      <p className="text-sm text-zinc-600 dark:text-zinc-400">
        {formatReportDate(report.date)} · แสดง {headingStatus}
      </p>

      <section className="grid gap-3 sm:grid-cols-2">
        <div className="rounded-xl border border-emerald-300 bg-emerald-50 px-4 py-4 dark:border-emerald-900 dark:bg-emerald-950/40">
          <p className="text-xs font-medium text-emerald-900 dark:text-emerald-200">
            ยอดขายรวม (ชำระแล้ว ไม่ถูกยกเลิก)
          </p>
          <p className="mt-1 text-2xl font-semibold text-emerald-950 dark:text-emerald-50">
            {formatMoney(report.summary.salesTotal)}
          </p>
          <p className="mt-1 text-xs text-emerald-900 dark:text-emerald-200">
            {report.summary.salesOrderCount} ออเดอร์ · นับตามวันที่ชำระ
          </p>
        </div>

        <div className="rounded-xl border border-zinc-200 px-4 py-4 dark:border-zinc-800">
          <p className="text-xs font-medium text-zinc-600 dark:text-zinc-400">
            ชำระแล้วแต่ยกเลิก (ไม่นับยอด)
          </p>
          <p className="mt-1 text-2xl font-semibold text-zinc-900 dark:text-zinc-50">
            {formatMoney(report.summary.cancelledPaidTotal)}
          </p>
          <p className="mt-1 text-xs text-zinc-500">
            {report.summary.cancelledPaidCount} ออเดอร์
          </p>
        </div>
      </section>

      <section className="flex flex-col gap-2 rounded-lg border border-zinc-200 px-4 py-3 text-sm dark:border-zinc-800">
        <h2 className="font-semibold text-zinc-900 dark:text-zinc-50">
          ออเดอร์ที่สั่งวันนี้แต่อยู่นอกยอดขาย
        </h2>
        <ul className="grid gap-1 text-xs text-zinc-600 sm:grid-cols-2 dark:text-zinc-400">
          <li>ร่าง: {report.summary.draftCount} ใบ</li>
          <li>ในถังขยะ: {report.summary.trashedCount} ใบ</li>
          <li>ยืนยันแล้วแต่ยังไม่ชำระ: {report.summary.unpaidConfirmedCount} ใบ</li>
          <li>ชำระวันอื่น: {report.summary.paidOtherDayCount} ใบ</li>
          <li>ยกเลิกและยังไม่ชำระ: {report.summary.cancelledUnpaidCount} ใบ</li>
        </ul>
        <p className="text-xs text-zinc-500">
          ออเดอร์ร่างและออเดอร์ในถังขยะไม่มีเวลาชำระ จึงไม่ถูกนับในยอดของวันนี้
        </p>
      </section>

      <ReportSection
        title="ยอดขายที่ชำระวันนี้"
        emptyText="ยังไม่มีออเดอร์ที่ชำระเงินในวันนี้"
        orders={report.sales}
        kind="sale"
      />

      {report.cancelled.length > 0 ? (
        <ReportSection
          title="ชำระแล้วแต่ยกเลิก — ไม่นับยอด"
          emptyText=""
          orders={report.cancelled}
          kind="cancelled"
        />
      ) : null}

      {report.other.length > 0 ? (
        <ReportSection
          title="ออเดอร์ที่สั่งวันนี้แต่อยู่นอกยอดขาย"
          emptyText=""
          orders={report.other}
          kind="other"
        />
      ) : null}
    </>
  );
}

function ReportSection({
  title,
  emptyText,
  orders,
  kind,
}: {
  title: string;
  emptyText: string;
  orders: ReportOrder[];
  kind: "sale" | "cancelled" | "other";
}) {
  return (
    <section className="flex flex-col gap-3">
      <h2 className="text-lg font-semibold text-zinc-900 dark:text-zinc-50">
        {title} ({orders.length})
      </h2>

      {orders.length === 0 ? (
        <p className="rounded-lg border border-zinc-200 px-4 py-6 text-center text-sm text-zinc-500 dark:border-zinc-800">
          {emptyText}
        </p>
      ) : (
        <ul className="flex flex-col gap-4">
          {orders.map((order) => (
            <ReportOrderCard key={order.id} order={order} kind={kind} />
          ))}
        </ul>
      )}
    </section>
  );
}

function ReportOrderCard({
  order,
  kind,
}: {
  order: ReportOrder;
  kind: "sale" | "cancelled" | "other";
}) {
  const statusClass =
    order.status === "cancelled"
      ? "bg-red-100 text-red-900 dark:bg-red-900/40 dark:text-red-200"
      : order.status === "draft"
        ? "bg-zinc-100 text-zinc-700 dark:bg-zinc-900 dark:text-zinc-300"
        : "bg-amber-100 text-amber-900 dark:bg-amber-900/40 dark:text-amber-200";

  return (
    <li className="rounded-xl border border-zinc-200 bg-white px-4 py-4 shadow-sm dark:border-zinc-800 dark:bg-zinc-950">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div className="flex flex-wrap items-center gap-2">
          <Link
            className="font-mono text-xs text-zinc-500 underline"
            href={`/orders/${order.id}`}
          >
            {order.orderNumber}
          </Link>
          <span
            className={`rounded-full px-2 py-0.5 text-xs font-medium ${statusClass}`}
          >
            {orderStatusLabels[order.status] ?? order.status}
          </span>
          {order.inTrash ? (
            <span className="rounded-full bg-zinc-200 px-2 py-0.5 text-xs font-medium text-zinc-700 dark:bg-zinc-800 dark:text-zinc-300">
              ถังขยะ
            </span>
          ) : null}
        </div>
        <span className="text-xs text-zinc-500">
          {kind === "sale"
            ? "นับยอดขาย"
            : kind === "cancelled"
              ? "ไม่นับยอด (ยกเลิก)"
              : otherReason(order)}
        </span>
      </div>

      <div className="mt-2 flex flex-col gap-1 text-xs text-zinc-500">
        <span>สั่งเมื่อ {formatTimestamp(order.createdAt)}</span>
        <span>
          ชำระเมื่อ{" "}
          {order.paidAt ? formatTimestamp(order.paidAt) : "ยังไม่ชำระ"}
        </span>
      </div>

      <div className="mt-3 flex flex-wrap gap-x-4 gap-y-1 text-sm">
        <span>
          <span className="text-zinc-500">สถานะชำระ: </span>
          {paymentStatusLabels[order.paymentStatus] ?? order.paymentStatus}
        </span>
        <span>
          <span className="text-zinc-500">วิธีจ่าย: </span>
          {order.paymentMethod
            ? (paymentMethodLabels[order.paymentMethod] ?? order.paymentMethod)
            : "—"}
        </span>
      </div>

      <div className="mt-3 border-t border-zinc-200 pt-3 dark:border-zinc-800">
        {order.items.length === 0 ? (
          <p className="text-sm text-zinc-500">ยังไม่มีรายการ</p>
        ) : (
          <ul className="flex flex-col gap-2">
            {order.items.map((item) => (
              <li
                key={item.id}
                className="flex items-baseline justify-between gap-3 text-sm"
              >
                <span className="text-zinc-800 dark:text-zinc-200">
                  {item.name}
                  {item.options.length > 0 ? (
                    <span className="ml-2 text-xs text-zinc-500">
                      ({item.options.join(", ")})
                    </span>
                  ) : null}
                  <span className="ml-2 text-xs text-zinc-500">
                    {item.quantity} ×{" "}
                    {item.unitPrice === null
                      ? "ยังไม่ตั้งราคา"
                      : formatMoney(item.unitPrice)}
                  </span>
                </span>
                <span className="shrink-0 font-medium text-zinc-900 dark:text-zinc-100">
                  {item.lineTotal === null ? "—" : formatMoney(item.lineTotal)}
                </span>
              </li>
            ))}
          </ul>
        )}

        <div className="mt-2 flex items-baseline justify-between border-t border-dashed border-zinc-200 pt-2 dark:border-zinc-800">
          <span className="text-sm font-medium text-zinc-700 dark:text-zinc-300">
            รวม
          </span>
          <span className="text-base font-semibold text-zinc-900 dark:text-zinc-50">
            {formatMoney(order.total)}
          </span>
        </div>
      </div>
    </li>
  );
}

function otherReason(order: ReportOrder): string {
  if (order.inTrash) return "ไม่นับยอด (ถังขยะ)";
  if (order.status === "draft") return "ไม่นับยอด (ยังเป็นร่าง)";
  if (order.status === "cancelled") return "ไม่นับยอด (ยกเลิก)";
  if (order.paymentStatus === "paid") return "นับยอดในวันที่ชำระ";
  return "ไม่นับยอด (ยังไม่ชำระ)";
}
