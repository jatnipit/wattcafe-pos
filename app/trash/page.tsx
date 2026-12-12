import { Suspense } from "react";
import { connection } from "next/server";

import { requireViewer } from "@/src/auth/guards";
import { createServiceClient } from "@/src/db/supabase";
import { formatMoney, formatTimestamp, orderStatusLabels } from "@/src/orders/format";
import { listTrashedOrders, type TrashedOrder } from "@/src/orders/queries";
import { formatPurgeEligibleAt } from "@/src/orders/retention";
import {
  card,
  cardList,
  emptyState,
  h1,
  lede,
  loadingText,
  meta,
  noticeWarning,
  orderStatusBadgeClass,
  pageShell,
  totalText,
} from "@/src/ui/styles";
import { AppNav } from "@/src/ui/app-nav";

import { RestoreButton } from "./restore-button";

export default function TrashPage() {
  return (
    <main className={pageShell}>
      <Suspense fallback={<p className={loadingText}>กำลังโหลด...</p>}>
        <TrashContent />
      </Suspense>
    </main>
  );
}

async function TrashContent() {
  // ต้อง defer ไปตอนมี request จริง เพราะ Supabase auth อ่านเวลาปัจจุบัน
  await connection();

  const viewer = await requireViewer();

  let orders: TrashedOrder[];

  try {
    orders = await listTrashedOrders(createServiceClient());
  } catch (error) {
    console.error("trash load failed", error);
    return (
      <p className={noticeWarning}>
        อ่านถังขยะไม่ได้ ตรวจว่าฐานข้อมูลทำงานอยู่และค่าใน .env.local ถูกต้อง
      </p>
    );
  }

  return (
    <>
      <header className="flex flex-col gap-4 border-b border-line pb-5">
        <div className="flex flex-col gap-2">
          <h1 className={h1}>ถังขยะ</h1>
          <p className={lede}>
            ใบที่ร้านลบเอง · กู้คืนได้ภายใน 45 วัน
          </p>
          <p className={meta}>
            เข้าใช้ในชื่อ {viewer.displayName} ·{" "}
            {viewer.role === "super_admin" ? "Super Admin" : "Staff"}
          </p>
          <p className={meta}>
            รอบล้างทำงานเมื่อมีข้อความแรกของแต่ละวันเข้ามา ไม่ใช่เที่ยงคืนเป๊ะ ·
            ใบจะเริ่มมีสิทธิ์ถูกล้างเมื่อครบ 45 วัน ·
            ใบที่เริ่มส่งหรือจบแล้วลบไม่ได้ ต้องใช้การยกเลิกแทน
          </p>
        </div>
        <AppNav role={viewer.role} current="/trash" />
      </header>

      {orders.length === 0 ? (
        <p className={emptyState}>ถังขยะว่าง</p>
      ) : (
        <ul className={cardList}>
          {orders.map((order) => (
            <TrashCard key={order.id} order={order} />
          ))}
        </ul>
      )}
    </>
  );
}

function TrashCard({ order }: { order: TrashedOrder }) {
  return (
    <li className={`${card} flex flex-col gap-4`}>
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div className="flex flex-wrap items-center gap-2">
          <span className="font-mono text-sm text-ink-muted">
            {order.orderNumber}
          </span>
          <span className={orderStatusBadgeClass(order.status)}>
            {orderStatusLabels[order.status] ?? order.status}
          </span>
        </div>
        <time dateTime={order.deletedAt} className={meta}>
          ลบเมื่อ {formatTimestamp(order.deletedAt)}
        </time>
      </div>

      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <span className="text-base text-ink-muted">
          {order.itemCount === 0
            ? "ไม่มีรายการ"
            : `${order.itemCount} รายการ`}
        </span>
        <span className={totalText}>{formatMoney(order.total)}</span>
      </div>

      <p className={noticeWarning}>
        จะเริ่มมีสิทธิ์ถูกล้างเมื่อครบ 45 วัน คือรอบล้างแรกหลังวันที่{" "}
        {formatPurgeEligibleAt(order.deletedAt)}
      </p>

      <RestoreButton orderId={order.id} />
    </li>
  );
}
