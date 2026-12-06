"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";

import {
  formatMoney,
  formatSatangInput,
  formatTimestamp,
  parseBahtInput,
  paymentMethodLabels,
  paymentStatusLabels,
} from "@/src/orders/format";
import type {
  PaymentHistoryEntry,
  PaymentInfo,
  PaymentMethod,
  PaymentStatus,
} from "@/src/orders/payment";

type Props = {
  orderId: string;
  orderStatus: string;
  initialVersion: number;
  payment: PaymentInfo;
  history: PaymentHistoryEntry[];
};

type ApiResponse = {
  order?: { version?: number };
  payment?: PaymentInfo;
  error?: { code?: string; message?: string };
};

const inputClass =
  "w-full rounded-md border border-zinc-300 bg-white px-3 py-2 text-sm disabled:bg-zinc-100 disabled:text-zinc-500 dark:border-zinc-700 dark:bg-zinc-900 dark:disabled:bg-zinc-800";

export function PaymentPanel({
  orderId,
  orderStatus,
  initialVersion,
  payment,
  history,
}: Props) {
  const router = useRouter();

  const [version, setVersion] = useState(initialVersion);
  const [status, setStatus] = useState<PaymentStatus>(payment.status);
  const [method, setMethod] = useState<PaymentMethod>(
    payment.method ?? "cash",
  );
  const [amount, setAmount] = useState(
    formatSatangInput(payment.amountReceived),
  );
  const [reference, setReference] = useState(
    payment.transferReference ?? "",
  );
  const [current, setCurrent] = useState(payment);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  async function handleSave() {
    const amountReceived = status === "paid" ? parseBahtInput(amount) : null;

    if (status === "paid" && amount.trim().length > 0 && amountReceived === null) {
      setError("จำนวนเงินที่รับไม่ถูกต้อง");
      return;
    }

    setBusy(true);
    setError(null);
    setNotice(null);

    try {
      const response = await fetch(`/api/orders/${orderId}/payment`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          version,
          status,
          method: status === "paid" ? method : null,
          amountReceived,
          transferReference: status === "paid" ? reference : null,
        }),
      });

      const data = (await response.json()) as ApiResponse;

      if (!response.ok) {
        setError(data.error?.message ?? "บันทึกการชำระเงินไม่สำเร็จ");
        // version ไม่ตรงแสดงว่ามีคนอื่นบันทึกไปแล้ว โหลดข้อมูลล่าสุดมาให้เห็น
        if (response.status === 409) router.refresh();
        return;
      }

      const nextVersion = data.order?.version;
      if (typeof nextVersion !== "number" || !data.payment) {
        setError("คำตอบจากเซิร์ฟเวอร์ไม่ถูกต้อง");
        return;
      }

      setVersion(nextVersion);
      setCurrent(data.payment);
      setNotice("บันทึกการชำระเงินแล้ว");
      router.refresh();
    } catch {
      setError("เชื่อมต่อเซิร์ฟเวอร์ไม่ได้");
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className="flex flex-col gap-4 rounded-xl border border-zinc-200 p-4 dark:border-zinc-800">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="text-lg font-semibold text-zinc-900 dark:text-zinc-50">
          การชำระเงิน
        </h2>
        <span
          className={
            current.status === "paid"
              ? "rounded-full bg-emerald-100 px-2 py-0.5 text-xs font-medium text-emerald-900 dark:bg-emerald-900/40 dark:text-emerald-200"
              : "rounded-full bg-amber-100 px-2 py-0.5 text-xs font-medium text-amber-900 dark:bg-amber-900/40 dark:text-amber-200"
          }
        >
          {paymentStatusLabels[current.status] ?? current.status}
        </span>
      </div>

      {current.status === "paid" ? (
        <dl className="grid gap-2 text-sm sm:grid-cols-2">
          <div>
            <dt className="text-xs text-zinc-500">วิธีจ่าย</dt>
            <dd>
              {current.method
                ? (paymentMethodLabels[current.method] ?? current.method)
                : "—"}
            </dd>
          </div>
          <div>
            <dt className="text-xs text-zinc-500">ชำระเมื่อ</dt>
            <dd>
              {current.paidAt ? formatTimestamp(current.paidAt) : "—"}
            </dd>
          </div>
          <div>
            <dt className="text-xs text-zinc-500">จำนวนเงินที่รับ</dt>
            <dd>
              {current.amountReceived === null
                ? "ไม่ได้บันทึก"
                : formatMoney(current.amountReceived)}
            </dd>
          </div>
          <div>
            <dt className="text-xs text-zinc-500">เลขอ้างอิงการโอน</dt>
            <dd>{current.transferReference ?? "—"}</dd>
          </div>
        </dl>
      ) : (
        <p className="text-sm text-zinc-500">ยังไม่บันทึกการชำระเงิน</p>
      )}

      {orderStatus === "cancelled" ? (
        <p className="rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-900 dark:border-amber-900 dark:bg-amber-950 dark:text-amber-200">
          ออเดอร์นี้ถูกยกเลิกแล้ว แม้บันทึกว่าชำระแล้วก็จะไม่ถูกนับเป็นยอดขาย
        </p>
      ) : null}

      <div className="grid gap-3 sm:grid-cols-2">
        <label className="flex flex-col gap-1 text-sm">
          <span className="font-medium">สถานะการชำระ</span>
          <select
            suppressHydrationWarning
            value={status}
            onChange={(event) =>
              setStatus(event.target.value as PaymentStatus)
            }
            className={inputClass}
          >
            <option value="unpaid">ยังไม่ชำระ</option>
            <option value="paid">ชำระแล้ว</option>
          </select>
        </label>

        <label className="flex flex-col gap-1 text-sm">
          <span className="font-medium">วิธีจ่าย</span>
          <select
            suppressHydrationWarning
            value={method}
            onChange={(event) =>
              setMethod(event.target.value as PaymentMethod)
            }
            disabled={status !== "paid"}
            className={inputClass}
          >
            <option value="cash">เงินสด</option>
            <option value="transfer">โอน</option>
          </select>
        </label>

        <label className="flex flex-col gap-1 text-sm">
          <span className="font-medium">จำนวนเงินที่รับ (บาท)</span>
          <input
            suppressHydrationWarning
            inputMode="decimal"
            value={amount}
            onChange={(event) => setAmount(event.target.value)}
            disabled={status !== "paid"}
            placeholder="ไม่บังคับ"
            className={inputClass}
          />
        </label>

        <label className="flex flex-col gap-1 text-sm">
          <span className="font-medium">เลขอ้างอิงการโอน</span>
          <input
            suppressHydrationWarning
            value={reference}
            onChange={(event) => setReference(event.target.value)}
            disabled={status !== "paid"}
            maxLength={120}
            placeholder="ไม่บังคับ"
            className={inputClass}
          />
        </label>
      </div>

      <p className="text-xs text-zinc-500">
        ระบบไม่คำนวณเงินทอน ไม่รองรับการจ่ายบางส่วน และไม่มีการคืนเงิน
        เวลาที่ชำระถูกบันทึกโดยเซิร์ฟเวอร์เมื่อเปลี่ยนเป็นชำระแล้วครั้งแรก
      </p>

      {error ? (
        <p
          role="alert"
          className="rounded-lg border border-red-300 bg-red-50 px-3 py-2 text-sm text-red-800 dark:border-red-900 dark:bg-red-950 dark:text-red-200"
        >
          {error}
        </p>
      ) : null}

      {notice ? (
        <p
          role="status"
          className="rounded-lg border border-emerald-300 bg-emerald-50 px-3 py-2 text-sm text-emerald-900 dark:border-emerald-900 dark:bg-emerald-950 dark:text-emerald-200"
        >
          {notice}
        </p>
      ) : null}

      <div>
        <button
          suppressHydrationWarning
          type="button"
          onClick={() => void handleSave()}
          disabled={busy}
          className="rounded-lg bg-zinc-900 px-4 py-2 text-sm font-medium text-white hover:bg-zinc-700 disabled:cursor-not-allowed disabled:opacity-50 dark:bg-zinc-50 dark:text-zinc-900 dark:hover:bg-zinc-300"
        >
          {busy ? "กำลังบันทึก..." : "บันทึกการชำระเงิน"}
        </button>
      </div>

      <div className="flex flex-col gap-2">
        <h3 className="text-sm font-semibold text-zinc-900 dark:text-zinc-50">
          ประวัติการชำระเงิน
        </h3>

        {history.length === 0 ? (
          <p className="text-sm text-zinc-500">ยังไม่มีประวัติ</p>
        ) : (
          <ul className="flex flex-col gap-2">
            {history.map((entry) => (
              <li
                key={entry.id}
                className="rounded-lg border border-zinc-200 px-3 py-2 text-sm dark:border-zinc-800"
              >
                <div className="flex flex-wrap items-baseline justify-between gap-2">
                  <span className="font-medium">
                    {paymentStatusLabels[entry.fromStatus] ?? entry.fromStatus}
                    {" → "}
                    {paymentStatusLabels[entry.toStatus] ?? entry.toStatus}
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
                {entry.method ? (
                  <p className="mt-1 text-xs text-zinc-600 dark:text-zinc-400">
                    วิธีจ่าย:{" "}
                    {paymentMethodLabels[entry.method] ?? entry.method}
                    {entry.amountReceived === null
                      ? ""
                      : ` · รับเงิน ${formatMoney(entry.amountReceived)}`}
                    {entry.transferReference
                      ? ` · อ้างอิง ${entry.transferReference}`
                      : ""}
                  </p>
                ) : null}
              </li>
            ))}
          </ul>
        )}
      </div>
    </section>
  );
}
