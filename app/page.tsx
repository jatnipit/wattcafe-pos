import Link from "next/link";
import { Suspense } from "react";
import { connection } from "next/server";

import { requireViewer } from "@/src/auth/guards";
import { createServiceClient } from "@/src/db/supabase";
import { listRecentOrders, type BoardOrder } from "@/src/orders/queries";
import {
  buttonPrimary,
  buttonSecondary,
  card,
  cardList,
  emptyState,
  h1,
  lede,
  loadingText,
  messageBody,
  messageTime,
  meta,
  noticeWarning,
  orderNumber,
  orderStatusBadgeClass,
  pageShell,
  sectionDivider,
  totalText,
} from "@/src/ui/styles";
import { AppNav } from "@/src/ui/app-nav";

import { BoardRealtime } from "./board-realtime";
import { NewOrderButton } from "./new-order-button";

const timestampFormat = new Intl.DateTimeFormat("th-TH", {
  timeZone: "Asia/Bangkok",
  day: "numeric",
  month: "short",
  hour: "2-digit",
  minute: "2-digit",
  second: "2-digit",
});

const moneyFormat = new Intl.NumberFormat("th-TH", {
  style: "currency",
  currency: "THB",
  minimumFractionDigits: 0,
  maximumFractionDigits: 2,
});

const statusLabels: Record<string, string> = {
  draft: "ร่าง",
  received: "รับแล้ว",
  preparing: "กำลังทำ",
  delivering: "กำลังส่ง",
  delivered: "ส่งแล้ว",
  cancelled: "ยกเลิก",
};

/** เงินในฐานข้อมูลเป็นสตางค์ แสดงผลเป็นบาท */
function formatMoney(satang: number): string {
  return moneyFormat.format(satang / 100);
}

/** LINE id ยาวและอ่านไม่มีความหมาย จึงแสดงแค่ท้ายเพื่อแยกผู้ส่งออกจากกัน */
function shortSenderId(value: string): string {
  return value.length > 6 ? `…${value.slice(-6)}` : value;
}

export default function Page() {
  return (
    <main className={pageShell}>
      <Suspense fallback={<p className={loadingText}>กำลังโหลด...</p>}>
        <Board />
      </Suspense>
    </main>
  );
}

async function Board() {
  // ต้อง defer ไปตอนมี request จริง ไม่ใช่ตอน build
  // ถ้าไม่เรียก connection() ก่อน การ throw จาก env ที่ยังไม่ตั้งจะถูกฝังลง static shell
  await connection();

  const viewer = await requireViewer();

  let orders: BoardOrder[];

  try {
    orders = await listRecentOrders(createServiceClient());
  } catch (error) {
    console.error("board load failed", error);
    return (
      <p className={noticeWarning}>
        อ่านออเดอร์ไม่ได้ ตรวจว่าฐานข้อมูลทำงานอยู่และค่าใน .env.local ถูกต้อง
      </p>
    );
  }

  return (
    <>
      <header className="flex flex-col gap-4 border-b border-line pb-5">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
          <div className="flex flex-col gap-2">
            <h1 className={h1}>กระดานออเดอร์</h1>
            <p className={lede}>
              ข้อความที่ร้านส่งต่อเข้ามาใน LINE OA ·
              ระบบไม่ส่งข้อความตอบกลับ
            </p>
          </div>
          <NewOrderButton />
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

      {orders.length === 0 ? (
        <p className={emptyState}>
          ยังไม่มีข้อความส่งเข้ามา — เมื่อร้านส่งต่อข้อความจากแชตลูกค้าเข้า
          LINE OA ข้อความจะขึ้นที่นี่
        </p>
      ) : (
        <ul className={cardList}>
          {orders.map((order) => (
            <OrderCard key={order.id} order={order} />
          ))}
        </ul>
      )}
    </>
  );
}

function OrderCard({ order }: { order: BoardOrder }) {
  const sentAt = order.lastMessageAt ?? order.createdAt;

  return (
    <li className={`${card} flex flex-col gap-4`}>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-2">
          <Link className={orderNumber} href={`/orders/${order.id}`}>
            {order.orderNumber}
          </Link>
          <span className={orderStatusBadgeClass(order.status)}>
            {statusLabels[order.status] ?? order.status}
          </span>
        </div>
        <time dateTime={sentAt} className={meta}>
          ล่าสุด {timestampFormat.format(new Date(sentAt))}
        </time>
      </div>

      {order.senderLineUserId ? (
        <p className={`${meta} truncate`} title={order.senderLineUserId}>
          ผู้ส่ง {shortSenderId(order.senderLineUserId)}
        </p>
      ) : null}

      {order.messages.length === 0 ? (
        <p className={meta}>
          ออเดอร์นี้สร้างเองจากหน้าร้าน ไม่มีข้อความจากลูกค้า
        </p>
      ) : (
        <ul className="flex flex-col gap-3">
          {order.messages.map((message) => (
            <li
              key={message.id}
              className="rounded-lg bg-surface-muted px-4 py-3"
            >
              <p className={messageBody}>{message.body}</p>
              <time dateTime={message.sentAt} className={messageTime}>
                ส่งเมื่อ {timestampFormat.format(new Date(message.sentAt))}
              </time>
            </li>
          ))}
        </ul>
      )}

      <div className={sectionDivider}>
        {order.items.length === 0 ? (
          <p className={meta}>
            ยังไม่มีรายการที่จับได้ · ยอด {formatMoney(order.total)}
          </p>
        ) : (
          <>
            <ul className="flex flex-col gap-2">
              {order.items.map((item) => (
                <li
                  key={item.id}
                  className="flex items-baseline justify-between gap-3 text-base"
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
            <div className={`${sectionDivider} mt-3 flex items-baseline justify-between`}>
              <span className="text-base font-medium text-ink">รวม</span>
              <span className={totalText}>{formatMoney(order.total)}</span>
            </div>
          </>
        )}
      </div>

      <Link
        className={
          order.status === "draft"
            ? `${buttonPrimary} w-full`
            : `${buttonSecondary} w-full`
        }
        href={`/orders/${order.id}`}
      >
        {order.status === "draft" ? "แก้ไขและยืนยัน" : "ดูรายละเอียด"}
      </Link>
    </li>
  );
}
