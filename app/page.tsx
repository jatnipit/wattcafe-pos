import Link from "next/link";
import { Suspense } from "react";
import { connection } from "next/server";

import { requireViewer } from "@/src/auth/guards";
import { createServiceClient } from "@/src/db/supabase";
import { listRecentOrders, type BoardOrder } from "@/src/orders/queries";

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
    <main className="mx-auto flex w-full max-w-3xl flex-1 flex-col gap-6 px-4 py-8 sm:px-6 sm:py-10">
      <Suspense
        fallback={<p className="text-sm text-zinc-500">กำลังโหลด...</p>}
      >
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
      <p className="rounded-lg border border-amber-300 bg-amber-50 px-4 py-3 text-sm text-amber-900">
        อ่านออเดอร์ไม่ได้ ตรวจว่าฐานข้อมูลทำงานอยู่และค่าใน .env.local ถูกต้อง
      </p>
    );
  }

  return (
    <>
      <header className="flex flex-col gap-2">
        <div className="flex flex-wrap items-baseline justify-between gap-2">
          <h1 className="text-2xl font-semibold text-zinc-900 dark:text-zinc-50">
            กระดานออเดอร์
          </h1>
          <div className="flex flex-wrap items-center gap-3">
            <NewOrderButton />
            <nav className="flex items-center gap-3 text-sm">
              <Link className="underline" href="/reports">
                รายงาน
              </Link>
              <Link className="underline" href="/trash">
                ถังขยะ
              </Link>
              {viewer.role === "super_admin" ? (
                <>
                  <Link className="underline" href="/admin/menus">
                    จัดการเมนู
                  </Link>
                  <Link className="underline" href="/admin">
                    จัดการบัญชี
                  </Link>
                </>
              ) : null}
              <form action="/auth/logout" method="post">
                <button suppressHydrationWarning type="submit" className="underline">
                  ออกจากระบบ
                </button>
              </form>
            </nav>
          </div>
        </div>
        <p className="text-sm text-zinc-600 dark:text-zinc-400">
          ข้อความที่ร้านส่งต่อเข้ามาใน LINE OA · ระบบไม่ส่งข้อความตอบกลับ
        </p>
        <p className="text-xs text-zinc-500">
          เข้าใช้ในชื่อ {viewer.displayName} ·{" "}
          {viewer.role === "super_admin" ? "Super Admin" : "Staff"}
        </p>
      </header>

      <BoardRealtime />

      {orders.length === 0 ? (
        <p className="rounded-lg border border-zinc-200 px-4 py-6 text-center text-sm text-zinc-500 dark:border-zinc-800">
          ยังไม่มีข้อความส่งเข้ามา
        </p>
      ) : (
        <ul className="flex flex-col gap-4">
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
    <li className="rounded-xl border border-zinc-200 bg-white px-4 py-4 shadow-sm dark:border-zinc-800 dark:bg-zinc-950">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div className="flex flex-wrap items-center gap-2">
          <Link
            className="font-mono text-xs text-zinc-500 underline"
            href={`/orders/${order.id}`}
          >
            {order.orderNumber}
          </Link>
          <span className="rounded-full bg-amber-100 px-2 py-0.5 text-xs font-medium text-amber-900 dark:bg-amber-900/40 dark:text-amber-200">
            {statusLabels[order.status] ?? order.status}
          </span>
        </div>
        <time
          dateTime={sentAt}
          className="text-xs text-zinc-500"
        >
          {timestampFormat.format(new Date(sentAt))}
        </time>
      </div>

      {order.senderLineUserId ? (
        <p
          className="mt-1 truncate font-mono text-[11px] text-zinc-400"
          title={order.senderLineUserId}
        >
          ผู้ส่ง {shortSenderId(order.senderLineUserId)}
        </p>
      ) : null}

      <ul className="mt-3 flex flex-col gap-2">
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
              ส่งเมื่อ {timestampFormat.format(new Date(message.sentAt))}
            </time>
          </li>
        ))}
      </ul>

      <div className="mt-3 border-t border-zinc-200 pt-3 dark:border-zinc-800">
        {order.items.length === 0 ? (
          <p className="text-sm text-zinc-500">
            ยังไม่มีรายการที่จับได้ · ยอด {formatMoney(order.total)}
          </p>
        ) : (
          <>
            <ul className="flex flex-col gap-2">
              {order.items.map((item) => (
                <li
                  key={item.id}
                  className="flex items-baseline justify-between gap-3 text-sm"
                >
                  <span className="text-zinc-800 dark:text-zinc-200">
                    {item.name}
                    <span className="ml-2 text-xs text-zinc-500">
                      {item.quantity} ×{" "}
                      {item.unitPrice === null
                        ? "ยังไม่ตั้งราคา"
                        : formatMoney(item.unitPrice)}
                    </span>
                  </span>
                  <span className="shrink-0 font-medium text-zinc-900 dark:text-zinc-100">
                    {item.lineTotal === null
                      ? "—"
                      : formatMoney(item.lineTotal)}
                  </span>
                </li>
              ))}
            </ul>
            <div className="mt-2 flex items-baseline justify-between border-t border-dashed border-zinc-200 pt-2 dark:border-zinc-800">
              <span className="text-sm font-medium text-zinc-700 dark:text-zinc-300">
                รวม
              </span>
              <span className="text-base font-semibold text-zinc-900 dark:text-zinc-50">
                {formatMoney(order.total)}
              </span>
            </div>
          </>
        )}
      </div>

      <div className="mt-3 flex justify-end">
        <Link className="text-sm underline" href={`/orders/${order.id}`}>
          {order.status === "draft" ? "แก้ไขและยืนยัน" : "ดูรายละเอียด"}
        </Link>
      </div>
    </li>
  );
}
