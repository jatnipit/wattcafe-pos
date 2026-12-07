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
import {
  badgeNeutral,
  buttonPrimary,
  card,
  cardList,
  emptyState,
  fieldLabel,
  h1,
  h2,
  input,
  loadingText,
  meta,
  noticeDanger,
  noticeInfo,
  noticeWarning,
  orderNumber,
  orderStatusBadgeClass,
  pageShellWide,
  sectionDivider,
  select,
  totalText,
} from "@/src/ui/styles";
import { AppNav } from "@/src/ui/app-nav";

const thaiDateFormat = new Intl.DateTimeFormat("th-TH", {
  timeZone: "Asia/Bangkok",
  weekday: "long",
  day: "numeric",
  month: "long",
  year: "numeric",
});

function formatReportDate(date: string): string {
  return thaiDateFormat.format(new Date(`${date}T00:00:00+07:00`));
}

export default function ReportsPage({
  searchParams,
}: PageProps<"/reports">) {
  return (
    <main className={pageShellWide}>
      <Suspense fallback={<p className={loadingText}>กำลังโหลด...</p>}>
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
      <p className={noticeWarning}>
        อ่านรายงานไม่ได้ ตรวจว่าฐานข้อมูลทำงานอยู่และค่าใน .env.local ถูกต้อง
      </p>
    );
  }

  const headingStatus = status
    ? (orderStatusLabels[status] ?? status)
    : "ทุกสถานะ";

  return (
    <>
      <header className="flex flex-col gap-4 border-b border-line pb-5">
        <div className="flex flex-col gap-2">
          <h1 className={h1}>รายงานยอดขาย</h1>
          <p className={meta}>
            เข้าใช้ในชื่อ {viewer.displayName} ·{" "}
            {viewer.role === "super_admin" ? "Super Admin" : "Staff"}
          </p>
        </div>
        <AppNav role={viewer.role} current="/reports" />
      </header>

      <p role="note" className={noticeInfo}>
        <strong>ตัวเลขคร่าว ๆ</strong> — ยอดนี้คิดจากราคาที่จับได้และ snapshot
        ตอนยืนยันออเดอร์ ไม่ใช่บัญชีที่ตรวจสอบแล้ว
        การแก้ราคาเมนูภายหลังไม่เปลี่ยนยอดของออเดอร์เก่า
      </p>

      {!dateIsValid ? (
        <p role="status" className={noticeDanger}>
          วันที่ในลิงก์ไม่ถูกต้อง จึงแสดงของวันนี้แทน
        </p>
      ) : null}

      <form
        method="get"
        action="/reports"
        className={`${card} flex flex-col gap-4 sm:flex-row sm:flex-wrap sm:items-end`}
      >
        <label className="flex flex-col gap-1.5 sm:w-52">
          <span className={fieldLabel}>วันที่ (Asia/Bangkok)</span>
          <input
            suppressHydrationWarning
            type="date"
            name="date"
            defaultValue={date}
            className={input}
          />
        </label>

        <label className="flex flex-col gap-1.5 sm:w-52">
          <span className={fieldLabel}>สถานะ</span>
          <select
            suppressHydrationWarning
            name="status"
            defaultValue={status ?? ""}
            className={select}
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
          className={`${buttonPrimary} w-full sm:w-auto`}
        >
          ดูรายงาน
        </button>
      </form>

      <p className={meta}>
        {formatReportDate(report.date)} · แสดง {headingStatus}
      </p>

      <section className="grid gap-4 sm:grid-cols-2">
        <div className="rounded-xl border border-success/30 bg-success-soft px-4 py-4 sm:px-5">
          <p className="text-base font-medium text-success">
            ยอดขายรวม (ชำระแล้ว ไม่ถูกยกเลิก)
          </p>
          <p className="mt-1 text-[2rem] font-bold leading-tight text-success">
            {formatMoney(report.summary.salesTotal)}
          </p>
          <p className="mt-1 text-sm text-success">
            {report.summary.salesOrderCount} ออเดอร์ · นับตามวันที่ชำระ
          </p>
        </div>

        <div className={card}>
          <p className="text-base font-medium text-ink-muted">
            ชำระแล้วแต่ยกเลิก (ไม่นับยอด)
          </p>
          <p className="mt-1 text-[2rem] font-bold leading-tight text-ink">
            {formatMoney(report.summary.cancelledPaidTotal)}
          </p>
          <p className="mt-1 text-sm text-ink-muted">
            {report.summary.cancelledPaidCount} ออเดอร์
          </p>
        </div>
      </section>

      <section className={`${card} flex flex-col gap-3`}>
        <h2 className={h2}>ออเดอร์ที่สั่งวันนี้แต่อยู่นอกยอดขาย</h2>
        <ul className="grid gap-1.5 text-base text-ink sm:grid-cols-2">
          <li>ร่าง: {report.summary.draftCount} ใบ</li>
          <li>ในถังขยะ: {report.summary.trashedCount} ใบ</li>
          <li>ยืนยันแล้วแต่ยังไม่ชำระ: {report.summary.unpaidConfirmedCount} ใบ</li>
          <li>ชำระวันอื่น: {report.summary.paidOtherDayCount} ใบ</li>
          <li>ยกเลิกและยังไม่ชำระ: {report.summary.cancelledUnpaidCount} ใบ</li>
        </ul>
        <p className={meta}>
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
      <h2 className={h2}>
        {title} ({orders.length})
      </h2>

      {orders.length === 0 ? (
        <p className={emptyState}>{emptyText}</p>
      ) : (
        <ul className={cardList}>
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
  return (
    <li className={`${card} flex flex-col gap-4`}>
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div className="flex flex-wrap items-center gap-2">
          <Link className={orderNumber} href={`/orders/${order.id}`}>
            {order.orderNumber}
          </Link>
          <span className={orderStatusBadgeClass(order.status)}>
            {orderStatusLabels[order.status] ?? order.status}
          </span>
          {order.inTrash ? (
            <span className={badgeNeutral}>ถังขยะ</span>
          ) : null}
        </div>
        <span className={meta}>
          {kind === "sale"
            ? "นับยอดขาย"
            : kind === "cancelled"
              ? "ไม่นับยอด (ยกเลิก)"
              : otherReason(order)}
        </span>
      </div>

      <div className="flex flex-col gap-1">
        <span className={meta}>
          สั่งเมื่อ {formatTimestamp(order.createdAt)}
        </span>
        <span className={meta}>
          ชำระเมื่อ{" "}
          {order.paidAt ? formatTimestamp(order.paidAt) : "ยังไม่ชำระ"}
        </span>
      </div>

      <div className="flex flex-wrap gap-x-5 gap-y-1 text-base">
        <span className="text-ink">
          <span className="text-ink-muted">สถานะชำระ: </span>
          {paymentStatusLabels[order.paymentStatus] ?? order.paymentStatus}
        </span>
        <span className="text-ink">
          <span className="text-ink-muted">วิธีจ่าย: </span>
          {order.paymentMethod
            ? (paymentMethodLabels[order.paymentMethod] ?? order.paymentMethod)
            : "—"}
        </span>
      </div>

      <div className={sectionDivider}>
        {order.items.length === 0 ? (
          <p className={meta}>ยังไม่มีรายการ</p>
        ) : (
          <ul className="flex flex-col gap-2">
            {order.items.map((item) => (
              <li
                key={item.id}
                className="flex items-baseline justify-between gap-3 text-base"
              >
                <span className="text-ink">
                  {item.name}
                  {item.options.length > 0 ? (
                    <span className="ml-2 text-sm text-ink-muted">
                      ({item.options.join(", ")})
                    </span>
                  ) : null}
                  <span className="ml-2 text-sm text-ink-muted">
                    {item.quantity} ×{" "}
                    {item.unitPrice === null
                      ? "ยังไม่ตั้งราคา"
                      : formatMoney(item.unitPrice)}
                  </span>
                </span>
                <span className="shrink-0 font-medium text-ink">
                  {item.lineTotal === null ? "—" : formatMoney(item.lineTotal)}
                </span>
              </li>
            ))}
          </ul>
        )}

        <div className={`${sectionDivider} mt-3 flex items-baseline justify-between`}>
          <span className="text-base font-medium text-ink">รวม</span>
          <span className={totalText}>{formatMoney(order.total)}</span>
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
