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

import { OrderEditor } from "./order-editor";
import { OrderActions } from "./order-actions";
import { PaymentPanel } from "./payment-panel";

export default function OrderPage({ params }: PageProps<"/orders/[id]">) {
  return (
    <main className="mx-auto flex w-full max-w-3xl flex-1 flex-col gap-6 px-4 py-8 sm:px-6 sm:py-10">
      <Suspense
        fallback={<p className="text-sm text-zinc-500">กำลังโหลด...</p>}
      >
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
  const [order, menus] = await Promise.all([
    getOrderForEdit(client, id),
    listMenuChoices(client),
  ]);

  if (!order) notFound();

  return (
    <>
      <header className="flex flex-col gap-2">
        <div className="flex flex-wrap items-baseline justify-between gap-2">
          <div className="flex flex-wrap items-center gap-2">
            <Link className="text-sm underline" href="/">
              ← กลับไปกระดาน
            </Link>
            <span className="font-mono text-xs text-zinc-500">
              {order.orderNumber}
            </span>
            <span className="rounded-full bg-amber-100 px-2 py-0.5 text-xs font-medium text-amber-900 dark:bg-amber-900/40 dark:text-amber-200">
              {orderStatusLabels[order.status] ?? order.status}
            </span>
          </div>
          <span className="text-xs text-zinc-500">
            {order.source === "manual" ? "สร้างเอง" : "จาก LINE"}
          </span>
        </div>

        <div className="flex flex-col gap-1 text-xs text-zinc-500">
          <span>สร้างเมื่อ {formatTimestamp(order.createdAt)}</span>
          {order.confirmedAt ? (
            <span>ยืนยันเมื่อ {formatTimestamp(order.confirmedAt)}</span>
          ) : null}
          {order.deliveredAt ? (
            <span>ส่งสำเร็จเมื่อ {formatTimestamp(order.deliveredAt)}</span>
          ) : null}
          {order.cancelledAt ? (
            <span>ยกเลิกเมื่อ {formatTimestamp(order.cancelledAt)}</span>
          ) : null}
        </div>
      </header>

      {order.status === "draft" ? (
        <OrderEditor order={order} menus={menus} />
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
    <div className="flex flex-col gap-6">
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

      {order.cancelledReason ? (
        <p className="rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-800 dark:border-red-900 dark:bg-red-950 dark:text-red-200">
          เหตุผลที่ยกเลิก: {order.cancelledReason}
        </p>
      ) : null}

      {order.customerName || order.note ? (
        <section className="flex flex-col gap-1 rounded-lg border border-zinc-200 p-4 text-sm dark:border-zinc-800">
          {order.customerName ? (
            <p>
              <span className="text-zinc-500">ชื่อลูกค้า: </span>
              {order.customerName}
            </p>
          ) : null}
          {order.note ? (
            <p>
              <span className="text-zinc-500">หมายเหตุ: </span>
              {order.note}
            </p>
          ) : null}
        </section>
      ) : null}

      <section className="flex flex-col gap-2">
        <h2 className="text-lg font-semibold text-zinc-900 dark:text-zinc-50">
          รายการ ({order.items.length})
        </h2>

        {order.items.length === 0 ? (
          <p className="text-sm text-zinc-500">ไม่มีรายการ</p>
        ) : (
          <ul className="flex flex-col gap-2">
            {order.items.map((item) => (
              <li
                key={item.id}
                className="flex items-baseline justify-between gap-3 rounded-lg border border-zinc-200 px-3 py-2 text-sm dark:border-zinc-800"
              >
                <span>
                  {item.name}
                  <span className="ml-2 text-xs text-zinc-500">
                    {item.quantity} ×{" "}
                    {item.unitPrice === null
                      ? "ยังไม่ตั้งราคา"
                      : formatMoney(item.unitPrice)}
                  </span>
                </span>
                <span className="shrink-0 font-medium">
                  {item.lineTotal === null
                    ? "—"
                    : formatMoney(item.lineTotal)}
                </span>
              </li>
            ))}
          </ul>
        )}

        <div className="flex items-baseline justify-between border-t border-dashed border-zinc-200 pt-2 dark:border-zinc-800">
          <span className="text-sm font-medium">รวม</span>
          <span className="text-base font-semibold">{formatMoney(total)}</span>
        </div>
      </section>

      {order.messages.length > 0 ? (
        <section className="flex flex-col gap-2">
          <h2 className="text-lg font-semibold text-zinc-900 dark:text-zinc-50">
            ข้อความต้นฉบับ
          </h2>
          <ul className="flex flex-col gap-2">
            {order.messages.map((message) => (
              <li
                key={message.id}
                className="rounded-lg bg-zinc-50 px-3 py-2 dark:bg-zinc-900"
              >
                <p className="whitespace-pre-wrap text-sm text-zinc-800 dark:text-zinc-200">
                  {message.body}
                </p>
                <time
                  dateTime={message.sentAt}
                  className="mt-1 block text-[11px] text-zinc-400"
                >
                  ส่งเมื่อ {formatTimestamp(message.sentAt)}
                </time>
              </li>
            ))}
          </ul>
        </section>
      ) : null}

      {order.history.length > 0 ? (
        <section className="flex flex-col gap-2">
          <h2 className="text-lg font-semibold text-zinc-900 dark:text-zinc-50">
            ประวัติสถานะ
          </h2>
          <ul className="flex flex-col gap-2">
            {order.history.map((entry) => (
              <li
                key={entry.id}
                className="rounded-lg border border-zinc-200 px-3 py-2 text-sm dark:border-zinc-800"
              >
                <div className="flex flex-wrap items-baseline justify-between gap-2">
                  <span className="font-medium">
                    {orderStatusLabels[entry.fromStatus] ?? entry.fromStatus}
                    {" → "}
                    {orderStatusLabels[entry.toStatus] ?? entry.toStatus}
                  </span>
                  <time
                    dateTime={entry.changedAt}
                    className="text-[11px] text-zinc-400"
                  >
                    {formatTimestamp(entry.changedAt)}
                  </time>
                </div>
                <p className="mt-1 text-xs text-zinc-500">
                  โดย {entry.changedByName ?? "ระบบ"}
                </p>
                {entry.reason ? (
                  <p className="mt-1 text-xs text-zinc-600 dark:text-zinc-400">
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
