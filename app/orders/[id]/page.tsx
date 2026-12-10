import Link from "next/link";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { connection } from "next/server";

import { requireViewer } from "@/src/auth/guards";
import { createServiceClient } from "@/src/db/supabase";
import {
  formatMoney,
  formatTimestamp,
  orderStatusLabels,
} from "@/src/orders/format";
import {
  getOrderForEdit,
  listMenuChoices,
  type EditableOrder,
} from "@/src/orders/queries";
import { isOrderId } from "@/src/orders/service";
import {
  badgeWarning,
  card,
  h2,
  loadingText,
  messageBody,
  messageTime,
  meta,
  navLink,
  noticeDanger,
  noticeWarning,
  orderStatusBadgeClass,
  pageShell,
  sectionDivider,
  totalText,
} from "@/src/ui/styles";

import { OrderActions } from "./order-actions";
import { OrderEditor } from "./order-editor";
import { PaymentPanel } from "./payment-panel";

export default function OrderPage({ params }: PageProps<"/orders/[id]">) {
  return (
    <main className={pageShell}>
      <Suspense fallback={<p className={loadingText}>กำลังโหลด...</p>}>
        <OrderContent params={params} />
      </Suspense>
    </main>
  );
}

async function OrderContent({
  params,
}: Pick<PageProps<"/orders/[id]">, "params">) {
  // ต้อง defer ไปตอนมี request จริง เพราะ Supabase auth อ่านเวลาปัจจุบัน
  await connection();

  const viewer = await requireViewer();

  const { id } = await params;
  if (!isOrderId(id)) notFound();

  const client = createServiceClient();
  const order = await getOrderForEdit(client, id);

  if (!order) notFound();

  const editable = order.status === "received";
  const menus = editable ? await listMenuChoices(client) : [];

  return (
    <>
      <header className="flex flex-col gap-4 border-b border-line pb-5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <Link className={navLink} href="/">
            ← กลับไปกระดาน
          </Link>
          <span className={meta}>
            {order.source === "manual" ? "สร้างเอง" : "จาก LINE"}
          </span>
        </div>

        <div className="flex flex-wrap items-center gap-3">
          <span className="font-mono text-base text-ink-muted">
            {order.orderNumber}
          </span>
          <span className={orderStatusBadgeClass(order.status)}>
            {orderStatusLabels[order.status] ?? order.status}
          </span>
          {order.unmatched ? (
            <span className={badgeWarning}>จับเมนูไม่ได้</span>
          ) : null}
        </div>

        <div className="flex flex-col gap-1">
          <span className={meta}>
            สร้างเมื่อ {formatTimestamp(order.createdAt)}
          </span>
          {order.deliveredAt ? (
            <span className={meta}>
              ส่งสำเร็จเมื่อ {formatTimestamp(order.deliveredAt)}
            </span>
          ) : null}
          {order.cancelledAt ? (
            <span className={meta}>
              ยกเลิกเมื่อ {formatTimestamp(order.cancelledAt)}
            </span>
          ) : null}
        </div>
      </header>

      {order.unmatched ? (
        <p className={noticeWarning}>
          ข้อความนี้ไม่ได้ระบุเมนูที่ระบบรู้จัก ·
          ถ้าไม่มีรายการจริง ระบบใช้ข้อความต้นฉบับเป็นรายการเริ่มต้น
        </p>
      ) : null}

      {editable ? (
        <OrderEditor key={order.version} order={order} menus={menus} />
      ) : (
        <ReadOnlyOrder order={order} viewerRole={viewer.role} />
      )}
    </>
  );
}

function ReadOnlyOrder({
  order,
  viewerRole,
}: {
  order: EditableOrder;
  viewerRole: "staff" | "super_admin";
}) {
  const total = order.items.reduce(
    (sum, item) => sum + (item.lineTotal ?? 0),
    0,
  );

  return (
    <div className="flex flex-col gap-6 lg:grid lg:grid-cols-[minmax(0,1fr)_22rem] lg:items-start">
      <div className="order-1 flex flex-col gap-6 lg:order-none">
        {order.cancelledReason ? (
          <p className={noticeDanger}>
            เหตุผลที่ยกเลิก: {order.cancelledReason}
          </p>
        ) : null}

        {order.messages.length > 0 ? (
          <section className="flex flex-col gap-3">
            <h2 className={h2}>ข้อความต้นฉบับ</h2>
            <ul className="flex flex-col gap-3">
              {order.messages.map((message) => (
                <li
                  key={message.id}
                  className="rounded-lg bg-surface-muted px-4 py-3"
                >
                  <p className={messageBody}>{message.body}</p>
                  <time dateTime={message.sentAt} className={messageTime}>
                    ส่งเมื่อ {formatTimestamp(message.sentAt)}
                  </time>
                </li>
              ))}
            </ul>
          </section>
        ) : null}

        <section className="flex flex-col gap-3">
          <h2 className={h2}>รายการ ({order.items.length})</h2>

          {order.items.length === 0 ? (
            <p className={`${card} text-base text-ink-muted`}>ไม่มีรายการ</p>
          ) : (
            <ul className="flex flex-col gap-2">
              {order.items.map((item) => (
                <li
                  key={item.id}
                  className="flex items-baseline justify-between gap-3 rounded-xl border border-line bg-surface px-4 py-3 text-base"
                >
                  <span className="text-ink">
                    {item.name}
                    <span className="ml-2 text-sm text-ink-muted">
                      {item.quantity} ×{" "}
                      {item.unitPrice === null
                        ? "ยังไม่ตั้งราคา"
                        : formatMoney(item.unitPrice)}
                    </span>
                  </span>
                  <span className="shrink-0 font-medium text-ink">
                    {item.lineTotal === null
                      ? "—"
                      : formatMoney(item.lineTotal)}
                  </span>
                </li>
              ))}
            </ul>
          )}

          <div
            className={`${sectionDivider} flex items-baseline justify-between`}
          >
            <span className="text-base font-medium text-ink">รวม</span>
            <span className={totalText}>{formatMoney(total)}</span>
          </div>
        </section>

        {order.customerName || order.note ? (
          <section className={`${card} flex flex-col gap-2 text-base`}>
            {order.customerName ? (
              <p>
                <span className="text-ink-muted">ชื่อลูกค้า: </span>
                {order.customerName}
              </p>
            ) : null}
            {order.note ? (
              <p>
                <span className="text-ink-muted">หมายเหตุ: </span>
                {order.note}
              </p>
            ) : null}
          </section>
        ) : null}
      </div>

      <aside className="order-2 flex flex-col gap-4 lg:order-none lg:sticky lg:top-6">
        <OrderActions
          orderId={order.id}
          status={order.status}
          version={order.version}
          viewerRole={viewerRole}
        />

        <PaymentPanel
          key={order.version}
          orderId={order.id}
          orderStatus={order.status}
          initialVersion={order.version}
          payment={order.payment}
          history={order.paymentHistory}
        />
      </aside>

      {order.history.length > 0 ? (
        <section className="order-3 flex flex-col gap-3 lg:order-none">
          <h2 className={h2}>ประวัติสถานะ</h2>
          <ul className="flex flex-col gap-2">
            {order.history.map((entry) => (
              <li
                key={entry.id}
                className="rounded-xl border border-line bg-surface px-4 py-3 text-base"
              >
                <div className="flex flex-wrap items-baseline justify-between gap-2">
                  <span className="font-medium text-ink">
                    {orderStatusLabels[entry.fromStatus] ?? entry.fromStatus}
                    {" → "}
                    {orderStatusLabels[entry.toStatus] ?? entry.toStatus}
                  </span>
                  <time dateTime={entry.changedAt} className={meta}>
                    {formatTimestamp(entry.changedAt)}
                  </time>
                </div>
                <p className={`${meta} mt-1`}>
                  โดย {entry.changedByName ?? "ระบบ"}
                </p>
                {entry.reason ? (
                  <p className="mt-1 text-base text-ink">
                    เหตุผล: {entry.reason}
                  </p>
                ) : null}
              </li>
            ))}
          </ul>
        </section>
      ) : null}
    </div>
  );
}
