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
import {
  buttonPrimary,
  card,
  choiceCard,
  fieldLabel,
  h2,
  h3,
  input,
  meta,
  metaSoft,
  noticeDanger,
  noticeSuccess,
  noticeWarning,
  paymentStatusBadgeClass,
} from "@/src/ui/styles";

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

const paymentStatusOptions: PaymentStatus[] = ["unpaid", "paid"];
const paymentMethodOptions: PaymentMethod[] = ["cash", "transfer"];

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
    <section className={`${card} flex flex-col gap-5`}>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className={h2}>การชำระเงิน</h2>
        <span className={paymentStatusBadgeClass(current.status)}>
          {paymentStatusLabels[current.status] ?? current.status}
        </span>
      </div>

      {current.status === "paid" ? (
        <dl className="grid gap-3 rounded-lg bg-surface-muted px-4 py-3 text-base sm:grid-cols-2">
          <div>
            <dt className="text-sm text-ink-muted">วิธีจ่าย</dt>
            <dd className="font-medium text-ink">
              {current.method
                ? (paymentMethodLabels[current.method] ?? current.method)
                : "—"}
            </dd>
          </div>
          <div>
            <dt className="text-sm text-ink-muted">ชำระเมื่อ</dt>
            <dd className="font-medium text-ink">
              {current.paidAt ? formatTimestamp(current.paidAt) : "—"}
            </dd>
          </div>
          <div>
            <dt className="text-sm text-ink-muted">จำนวนเงินที่รับ</dt>
            <dd className="font-medium text-ink">
              {current.amountReceived === null
                ? "ไม่ได้บันทึก"
                : formatMoney(current.amountReceived)}
            </dd>
          </div>
          <div>
            <dt className="text-sm text-ink-muted">เลขอ้างอิงการโอน</dt>
            <dd className="font-medium text-ink">
              {current.transferReference ?? "—"}
            </dd>
          </div>
        </dl>
      ) : (
        <p className={meta}>ยังไม่บันทึกการชำระเงิน</p>
      )}

      {orderStatus === "cancelled" ? (
        <p className={noticeWarning}>
          ออเดอร์นี้ถูกยกเลิกแล้ว แม้บันทึกว่าชำระแล้วก็จะไม่ถูกนับเป็นยอดขาย
        </p>
      ) : null}

      <fieldset className="flex flex-col gap-2">
        <legend className={`${fieldLabel} mb-1`}>สถานะการชำระ</legend>
        <div className="grid gap-2 sm:grid-cols-2">
          {paymentStatusOptions.map((value) => (
            <label key={value} className={choiceCard}>
              <input
                suppressHydrationWarning
                type="radio"
                name="payment-status"
                value={value}
                checked={status === value}
                onChange={() => setStatus(value)}
                className="sr-only"
              />
              {paymentStatusLabels[value] ?? value}
            </label>
          ))}
        </div>
      </fieldset>

      <fieldset className="flex flex-col gap-2">
        <legend className={`${fieldLabel} mb-1`}>วิธีจ่าย</legend>
        <div className="grid gap-2 sm:grid-cols-2">
          {paymentMethodOptions.map((value) => (
            <label key={value} className={choiceCard}>
              <input
                suppressHydrationWarning
                type="radio"
                name="payment-method"
                value={value}
                checked={method === value}
                onChange={() => setMethod(value)}
                disabled={status !== "paid"}
                className="sr-only"
              />
              {paymentMethodLabels[value] ?? value}
            </label>
          ))}
        </div>
      </fieldset>

      <label className="flex flex-col gap-1.5">
        <span className={fieldLabel}>จำนวนเงินที่รับ (บาท)</span>
        <input
          suppressHydrationWarning
          inputMode="decimal"
          value={amount}
          onChange={(event) => setAmount(event.target.value)}
          disabled={status !== "paid"}
          placeholder="ไม่บังคับ"
          className={input}
        />
      </label>

      <label className="flex flex-col gap-1.5">
        <span className={fieldLabel}>เลขอ้างอิงการโอน</span>
        <input
          suppressHydrationWarning
          value={reference}
          onChange={(event) => setReference(event.target.value)}
          disabled={status !== "paid"}
          maxLength={120}
          placeholder="ไม่บังคับ"
          className={input}
        />
      </label>

      <p className={metaSoft}>
        ระบบไม่คำนวณเงินทอน ไม่รองรับการจ่ายบางส่วน และไม่มีการคืนเงิน
        เวลาที่ชำระถูกบันทึกโดยเซิร์ฟเวอร์เมื่อเปลี่ยนเป็นชำระแล้วครั้งแรก
      </p>

      {error ? (
        <p role="alert" className={noticeDanger}>
          {error}
        </p>
      ) : null}

      {notice ? (
        <p role="status" className={noticeSuccess}>
          {notice}
        </p>
      ) : null}

      <button
        suppressHydrationWarning
        type="button"
        onClick={() => void handleSave()}
        disabled={busy}
        className={`${buttonPrimary} w-full`}
      >
        {busy ? "กำลังบันทึก..." : "บันทึกการชำระเงิน"}
      </button>

      <div className="flex flex-col gap-2 border-t border-line pt-4">
        <h3 className={h3}>ประวัติการชำระเงิน</h3>

        {history.length === 0 ? (
          <p className={meta}>ยังไม่มีประวัติ</p>
        ) : (
          <ul className="flex flex-col gap-2">
            {history.map((entry) => (
              <li
                key={entry.id}
                className="rounded-lg border border-line px-3 py-2 text-base"
              >
                <div className="flex flex-wrap items-baseline justify-between gap-2">
                  <span className="font-medium text-ink">
                    {paymentStatusLabels[entry.fromStatus] ?? entry.fromStatus}
                    {" → "}
                    {paymentStatusLabels[entry.toStatus] ?? entry.toStatus}
                  </span>
                  <time dateTime={entry.changedAt} className={meta}>
                    {formatTimestamp(entry.changedAt)}
                  </time>
                </div>
                <p className={`${meta} mt-1`}>
                  โดย {entry.changedByName ?? "ระบบ"}
                </p>
                {entry.method ? (
                  <p className="mt-1 text-base text-ink">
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
