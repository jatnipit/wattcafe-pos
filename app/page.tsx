import Link from "next/link";
import { connection } from "next/server";
import { Suspense } from "react";

import { requireViewer } from "@/src/auth/guards";
import { createServiceClient } from "@/src/db/supabase";
import {
  bangkokDayStart,
  formatWaitingTime,
  groupBoardOrders,
  parseBoardTab,
} from "@/src/orders/board";
import {
  formatMoney,
  formatTimestamp,
  orderStatusChangedLabels,
  orderStatusLabels,
  paymentStatusLabels,
} from "@/src/orders/format";
import {
  type BoardOrder,
  type DoneOrder,
  listActiveOrders,
  listCompletedOrdersSince,
} from "@/src/orders/queries";
import { AppNav } from "@/src/ui/app-nav";
import {
  badgeNeutral,
  badgeWarning,
  emptyState,
  h1,
  h2,
  lede,
  loadingText,
  messageBody,
  messageTime,
  meta,
  navLink,
  noticeWarning,
  orderStatusBadgeClass,
  pageShell,
  paymentStatusBadgeClass,
  totalText,
} from "@/src/ui/styles";

import { BoardAdvanceButton } from "./board-advance-button";
import { BoardNewOrdersPill } from "./board-new-orders";
import { BoardRealtime } from "./board-realtime";

const timeFormat = new Intl.DateTimeFormat("th-TH", {
  timeZone: "Asia/Bangkok",
  hour: "2-digit",
  minute: "2-digit",
});

/**
 * กระดานออเดอร์
 *
 * หนึ่งแท็บต่อหนึ่งกองงาน: ต้องทำ (default) → กำลังส่ง → จบแล้ว (เฉพาะวันนี้)
 * ไทล์ด้านบนทำหน้าที่เป็นแท็บพร้อมตัวเลข ไม่ใช่ปุ่มเลื่อนไปยังส่วนในหน้าเดียว
 */
export default function Page({ searchParams }: PageProps<"/">) {
  return (
    <main className={pageShell}>
      <Suspense fallback={<p className={loadingText}>กำลังโหลด...</p>}>
        <Board searchParams={searchParams} />
      </Suspense>
    </main>
  );
}

async function Board({
  searchParams,
}: {
  searchParams: PageProps<"/">["searchParams"];
}) {
  // ต้อง defer ไปตอนมี request จริง ไม่ใช่ตอน build
  // ถ้าไม่เรียก connection() ก่อน การ throw จาก env ที่ยังไม่ตั้งจะถูกฝังลง static shell
  await connection();

  const viewer = await requireViewer();
  const params = await searchParams;
  const tab = parseBoardTab(params.tab);

  const client = createServiceClient();

  let active: BoardOrder[];
  let done: DoneOrder[];

  try {
    [active, done] = await Promise.all([
      listActiveOrders(client),
      listCompletedOrdersSince(client, bangkokDayStart(new Date())),
    ]);
  } catch (error) {
    console.error("board load failed", error);
    return (
      <p className={noticeWarning}>
        อ่านออเดอร์ไม่ได้ ตรวจว่าฐานข้อมูลทำงานอยู่และค่าใน .env.local ถูกต้อง
      </p>
    );
  }

  const grouped = groupBoardOrders(active);
  const received = grouped.received;
  const delivering = grouped.delivering;
  // เวลาเดียวกันทั้งหน้า เพื่อให้เวลารอทุกใบอ้างอิงจุดเดียวกัน
  const now = new Date();

  return (
    <>
      <header className="flex flex-col gap-4 border-b border-line pb-5">
        <div className="flex flex-col gap-2">
          <h1 className={h1}>กระดานออเดอร์</h1>
          <p className={lede}>
            ข้อความที่ร้านส่งต่อเข้ามาใน LINE OA · บอทตอบเฉพาะคำสั่งผูกบัญชี
          </p>
        </div>

        <div className="flex flex-col gap-2">
          <p className={meta}>
            เข้าใช้ในชื่อ {viewer.displayName} ·{" "}
            {viewer.role === "super_admin" ? "Super Admin" : "Staff"}
          </p>
          <AppNav role={viewer.role} current="/" />
        </div>
      </header>

      <BoardRealtime />

      <nav aria-label="แท็บกระดาน" className="grid grid-cols-3 gap-2">
        <BoardTile
          href="/?tab=received"
          count={received.length}
          label="ต้องทำ"
          current={tab === "received"}
        />
        <BoardTile
          href="/?tab=delivering"
          count={delivering.length}
          label="กำลังส่ง"
          current={tab === "delivering"}
        />
        <BoardTile
          href="/?tab=done"
          count={done.length}
          label="จบแล้ว"
          current={tab === "done"}
        />
      </nav>

      {tab === "done" ? (
        <DoneSection orders={done} />
      ) : tab === "delivering" ? (
        <BoardSection
          title="กำลังส่ง"
          count={delivering.length}
          emptyText="ไม่มีใบที่กำลังส่ง"
          emptyAction={
            received.length > 0
              ? {
                  href: "/?tab=received",
                  label: `กลับไปต้องทำ (${received.length})`,
                }
              : done.length > 0
                ? {
                    href: "/?tab=done",
                    label: `ดูจบแล้ววันนี้ (${done.length})`,
                  }
                : null
          }
          orders={delivering}
          now={now}
        />
      ) : (
        <>
          <BoardNewOrdersPill
            orderIds={received.map((order) => order.id)}
          />

          {received.length === 0 && delivering.length === 0 ? (
            <p className={emptyState}>
              ยังไม่มีงานค้าง — ออเดอร์ใหม่จะขึ้นที่นี่ทันทีที่ข้อความเข้ามา
            </p>
          ) : (
            <BoardSection
              title="ต้องทำ"
              count={received.length}
              emptyText="ไม่มีใบที่รอเริ่มทำ"
              emptyAction={
                delivering.length > 0
                  ? {
                      href: "/?tab=delivering",
                      label: `ไปกำลังส่ง (${delivering.length})`,
                    }
                  : null
              }
              orders={received}
              now={now}
            />
          )}
        </>
      )}
    </>
  );
}

function BoardTile({
  href,
  count,
  label,
  current,
}: {
  href: string;
  count: number;
  label: string;
  current: boolean;
}) {
  return (
    <Link
      href={href}
      aria-current={current ? "page" : undefined}
      className={`flex min-h-20 flex-col items-center justify-center gap-1 rounded-xl border px-2 py-3 ${
        current
          ? "border-brand bg-brand-soft text-brand-ink"
          : "border-line bg-surface text-ink"
      }`}
    >
      <span className="text-2xl font-bold leading-none">{count}</span>
      <span className="text-sm font-medium">{label}</span>
    </Link>
  );
}

function BoardSection({
  title,
  count,
  emptyText,
  emptyAction,
  orders,
  now,
}: {
  title: string;
  count: number;
  emptyText: string;
  emptyAction: { href: string; label: string } | null;
  orders: BoardOrder[];
  now: Date;
}) {
  return (
    <section className="flex flex-col gap-3">
      <div className="flex items-baseline justify-between gap-3 border-b border-line pb-2">
        <h2 className={h2}>
          {title}
          <span className="ml-2 text-base font-medium text-ink-muted">
            {count} ใบ
          </span>
        </h2>
        <span className={meta}>เก่าสุดก่อน</span>
      </div>

      {orders.length === 0 ? (
        <div className="flex flex-col items-center gap-3">
          <p className={`${emptyState} w-full`}>{emptyText}</p>
          {emptyAction ? (
            <Link href={emptyAction.href} className={navLink}>
              {emptyAction.label}
            </Link>
          ) : null}
        </div>
      ) : (
        <ul className="flex flex-col gap-4">
          {orders.map((order) => (
            <OrderCard key={order.id} order={order} now={now} />
          ))}
        </ul>
      )}
    </section>
  );
}

function OrderCard({ order, now }: { order: BoardOrder; now: Date }) {
  return (
    <li
      id={`order-${order.id}`}
      className="scroll-mt-4 overflow-hidden rounded-xl border border-line-strong bg-surface"
    >
      <div className="flex items-start justify-between gap-3 border-b border-dashed border-line px-4 py-3">
        <div className="flex min-w-0 flex-col gap-1">
          <div className="flex flex-wrap items-center gap-2">
            <span className="font-mono text-sm text-ink-muted">
              {order.orderNumber}
            </span>
            <span className={orderStatusBadgeClass(order.status)}>
              {orderStatusLabels[order.status] ?? order.status}
            </span>
            <span className={paymentStatusBadgeClass(order.paymentStatus)}>
              {paymentStatusLabels[order.paymentStatus] ?? order.paymentStatus}
            </span>
            {order.unmatched ? (
              <span className={badgeWarning}>จับเมนูไม่ได้</span>
            ) : null}
            {order.source === "manual" ? (
              <span className={badgeNeutral}>สร้างเองจากหน้าร้าน</span>
            ) : null}
          </div>
          <p className={meta}>
            {orderStatusChangedLabels[order.status] ?? "เปลี่ยนสถานะ"}{" "}
            <time dateTime={order.statusChangedAt}>
              {timeFormat.format(new Date(order.statusChangedAt))}
            </time>{" "}
            น.
          </p>
        </div>

        <div className="shrink-0 text-right">
          <span className="whitespace-nowrap text-xl font-bold text-ink">
            {formatWaitingTime(now, order.createdAt)}
          </span>
          <span className="mt-1 block text-xs text-ink-muted">เวลารอ</span>
        </div>
      </div>

      <div className="flex flex-col gap-3 px-4 py-4">
        {order.messages.length === 0 ? (
          <p
            className={`${meta} rounded-lg border border-dashed border-line px-4 py-3`}
          >
            ไม่มีข้อความจากลูกค้า
          </p>
        ) : (
          <ul className="flex flex-col gap-2">
            {order.messages.map((message) => (
              <li
                key={message.id}
                className="rounded-lg bg-surface-muted px-4 py-3"
              >
                <p className={messageBody}>{message.body}</p>
                <time
                  dateTime={message.sentAt}
                  className={messageTime}
                >
                  ส่งเมื่อ {formatTimestamp(message.sentAt)}
                </time>
              </li>
            ))}
          </ul>
        )}

        <div className="flex items-baseline justify-between gap-3">
          <span className="text-base text-ink-muted">
            {order.items.length === 0
              ? "ยังไม่มีรายการที่จับได้"
              : `${order.items.length} รายการ`}
          </span>
          <span className={totalText}>{formatMoney(order.total)}</span>
        </div>
      </div>

      <div className="border-t border-line px-4 py-3">
        <BoardAdvanceButton
          orderId={order.id}
          status={order.status}
          version={order.version}
        />
      </div>
    </li>
  );
}

function DoneSection({ orders }: { orders: DoneOrder[] }) {
  return (
    <section className="flex flex-col gap-3">
      <div className="flex items-baseline justify-between gap-3 border-b border-line pb-2">
        <h2 className={h2}>
          จบแล้ววันนี้
          <span className="ml-2 text-base font-medium text-ink-muted">
            {orders.length} ใบ
          </span>
        </h2>
        <Link
          href="/?tab=received"
          className="text-base font-medium text-ink-muted underline decoration-line underline-offset-4"
        >
          ← กลับไปต้องทำ
        </Link>
      </div>

      <p className={meta}>
        แสดงเฉพาะของวันนี้ · ข้อความลูกค้าฉบับเต็มอยู่ในหน้ารายละเอียด
      </p>

      {orders.length === 0 ? (
        <p className={emptyState}>วันนี้ยังไม่มีออเดอร์ที่จบแล้ว</p>
      ) : (
        <ul className="flex flex-col gap-2">
          {orders.map((order) => (
            <li key={order.id}>
              <Link
                href={`/orders/${order.id}`}
                className="flex items-center justify-between gap-3 rounded-xl border border-line bg-surface px-4 py-3 hover:bg-surface-muted"
              >
                <span className="flex min-w-0 items-center gap-2">
                  <span className="font-mono text-sm text-ink-muted">
                    {order.orderNumber}
                  </span>
                  <span className={orderStatusBadgeClass(order.status)}>
                    {orderStatusLabels[order.status] ?? order.status}
                  </span>
                </span>
                <span className="flex shrink-0 items-center gap-3">
                  <span className="text-base font-semibold text-ink">
                    {formatMoney(order.total)}
                  </span>
                  <time dateTime={order.completedAt} className={meta}>
                    {timeFormat.format(new Date(order.completedAt))}
                  </time>
                </span>
              </Link>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
