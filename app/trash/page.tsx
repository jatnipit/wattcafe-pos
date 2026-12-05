import Link from "next/link";
import { Suspense } from "react";
import { connection } from "next/server";

import { requireViewer } from "@/src/auth/guards";
import { createServiceClient } from "@/src/db/supabase";
import { formatMoney, formatTimestamp, orderStatusLabels } from "@/src/orders/format";
import { listTrashedOrders, type TrashedOrder } from "@/src/orders/queries";
import { formatPurgeEligibleAt } from "@/src/orders/retention";

import { RestoreButton } from "./restore-button";

export default function TrashPage() {
  return (
    <main className="mx-auto flex w-full max-w-3xl flex-1 flex-col gap-6 px-4 py-8 sm:px-6 sm:py-10">
      <Suspense
        fallback={<p className="text-sm text-zinc-500">กำลังโหลด...</p>}
      >
        <TrashContent />
      </Suspense>
    </main>
  );
}

async function TrashContent() {
  // ต้อง defer ไปตอนมี request จริง เพราะ Supabase auth อ่านเวลาปัจจุบัน
  await connection();

  await requireViewer();

  let orders: TrashedOrder[];

  try {
    orders = await listTrashedOrders(createServiceClient());
  } catch (error) {
    console.error("trash load failed", error);
    return (
      <p className="rounded-lg border border-amber-300 bg-amber-50 px-4 py-3 text-sm text-amber-900">
        อ่านถังขยะไม่ได้ ตรวจว่าฐานข้อมูลทำงานอยู่และค่าใน .env.local ถูกต้อง
      </p>
    );
  }

  return (
    <>
      <header className="flex flex-col gap-2">
        <div className="flex flex-wrap items-baseline justify-between gap-2">
          <h1 className="text-2xl font-semibold text-zinc-900 dark:text-zinc-50">
            ถังขยะ
          </h1>
          <Link className="text-sm underline" href="/">
            ← กลับไปกระดาน
          </Link>
        </div>
        <p className="text-sm text-zinc-600 dark:text-zinc-400">
          ใบร่างที่ร้านลบเอง · กู้คืนได้จนถึงรอบล้างถัดไป
        </p>
        <p className="text-xs text-zinc-500">
          รอบล้างทำงานเมื่อมีข้อความแรกของแต่ละวันเข้ามา ไม่ใช่เที่ยงคืนเป๊ะ ·
          ใบที่ยืนยันแล้วลบไม่ได้ ต้องใช้การยกเลิกแทน
        </p>
      </header>

      {orders.length === 0 ? (
        <p className="rounded-lg border border-zinc-200 px-4 py-6 text-center text-sm text-zinc-500 dark:border-zinc-800">
          ถังขยะว่าง
        </p>
      ) : (
        <ul className="flex flex-col gap-4">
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
    <li className="rounded-xl border border-zinc-200 bg-white px-4 py-4 shadow-sm dark:border-zinc-800 dark:bg-zinc-950">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div className="flex flex-wrap items-center gap-2">
          <span className="font-mono text-xs text-zinc-500">
            {order.orderNumber}
          </span>
          <span className="rounded-full bg-zinc-100 px-2 py-0.5 text-xs font-medium text-zinc-700 dark:bg-zinc-900 dark:text-zinc-300">
            {orderStatusLabels[order.status] ?? order.status}
          </span>
        </div>
        <time dateTime={order.deletedAt} className="text-xs text-zinc-500">
          ลบเมื่อ {formatTimestamp(order.deletedAt)}
        </time>
      </div>

      <div className="mt-3 flex flex-wrap items-baseline justify-between gap-2 text-sm">
        <span className="text-zinc-600 dark:text-zinc-400">
          {order.itemCount === 0
            ? "ไม่มีรายการ"
            : `${order.itemCount} รายการ`}
        </span>
        <span className="font-medium">{formatMoney(order.total)}</span>
      </div>

      <p className="mt-3 rounded-lg bg-zinc-50 px-3 py-2 text-xs text-zinc-600 dark:bg-zinc-900 dark:text-zinc-400">
        จะถูกล้างถาวรในรอบล้างถัดไป หลัง 00:00 น. ของวันที่{" "}
        {formatPurgeEligibleAt(order.deletedAt)}
      </p>

      <div className="mt-3 flex justify-end">
        <RestoreButton orderId={order.id} />
      </div>
    </li>
  );
}
