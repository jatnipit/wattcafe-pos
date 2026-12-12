"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useRef, useState } from "react";

import {
  ADVANCE_BY_STATUS,
  type AdvanceStep,
  postTransition,
} from "@/src/orders/advance";
import {
  formatMoney,
  formatTimestamp,
  orderStatusLabels,
  paymentStatusLabels,
} from "@/src/orders/format";
import type { EditableOrder, MenuChoice } from "@/src/orders/queries";
import { ConfirmDialog } from "@/src/ui/confirm-dialog";
import {
  badgeWarning,
  buttonPrimary,
  buttonSecondary,
  card,
  emptyState,
  h2,
  meta,
  messageBody,
  messageTime,
  navLink,
  noticeDanger,
  noticeInfo,
  orderStatusBadgeClass,
  paymentStatusBadgeClass,
  sectionDivider,
  totalText,
} from "@/src/ui/styles";

import { OrderEditor, type OrderEditorHandle } from "./order-editor";
import { PaymentPanel } from "./payment-panel";

const FORM_ID = "order-editor-form";

/** คำอธิบายผลของการเปลี่ยนสถานะ ใช้ในหน้ารายละเอียดเท่านั้น */
const ADVANCE_HINTS: Record<string, string> = {
  received: "เริ่มส่งแล้วจะแก้ไขรายการไม่ได้",
  delivering: "ปิดงานแล้วจะเปลี่ยนสถานะต่อไม่ได้",
};

type Props = {
  order: EditableOrder;
  menus: MenuChoice[];
  viewerRole: "staff" | "super_admin";
};

/**
 * เนื้อหาหน้ารายละเอียดออเดอร์ทั้งหมด (client)
 *
 * อยู่เป็นก้อนเดียวเพราะปุ่มใน sticky bar ต้องรู้ว่ามีการแก้ไขค้างอยู่
 * และต้องสั่งบันทึกจากตัวแก้ไขก่อนเปลี่ยนสถานะ — สถานะพวกนี้ข้าม
 * component ยากถ้าแยกกันเป็น server component
 */
export function OrderDetail({ order, menus, viewerRole }: Props) {
  const router = useRouter();
  const editorRef = useRef<OrderEditorHandle | null>(null);

  const editable = order.status === "received";
  const advance = ADVANCE_BY_STATUS[order.status];
  const canCancel =
    order.status === "received" ||
    (order.status === "delivering" && viewerRole === "super_admin");

  const [dirty, setDirty] = useState(false);
  const [saving, setSaving] = useState(false);
  const [editorError, setEditorError] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const [guardOpen, setGuardOpen] = useState(false);
  const [guardError, setGuardError] = useState<string | null>(null);
  const [confirmOpen, setConfirmOpen] = useState(false);
  /** version หลังบันทึกก่อนส่งต่อ ใช้ยืนยันปิดงานโดยไม่ให้ version ตกไป */
  const [confirmVersion, setConfirmVersion] = useState<number | null>(null);

  const [cancelOpen, setCancelOpen] = useState(false);
  const [cancelReason, setCancelReason] = useState("");
  const [cancelError, setCancelError] = useState<string | null>(null);

  async function send(
    toStatus: string,
    reason?: string,
    versionOverride?: number,
  ): Promise<boolean> {
    setBusy(toStatus);
    setError(null);

    const result = await postTransition({
      orderId: order.id,
      version: versionOverride ?? order.version,
      status: toStatus,
      reason,
    });

    if (!result.ok) {
      setError(result.message);
      // version ไม่ตรงแสดงว่ามีคนอื่นเปลี่ยนไปแล้ว โหลดสถานะล่าสุดมาให้เห็น
      if (result.status === 409) router.refresh();
      setBusy(null);
      return false;
    }

    router.refresh();
    setBusy(null);
    return true;
  }

  function handleAdvance() {
    if (!advance || busy !== null || saving) return;

    if (editable && dirty) {
      setGuardError(null);
      setGuardOpen(true);
      return;
    }

    if (advance.confirm) {
      setConfirmVersion(null);
      setConfirmOpen(true);
      return;
    }

    void send(advance.status);
  }

  async function saveBeforeAdvance() {
    if (!advance) return;

    setGuardError(null);
    const result = await editorRef.current?.save();

    if (!result) return;

    if ("error" in result) {
      setGuardError(result.error);
      return;
    }

    setGuardOpen(false);

    // ใบ delivering ต้องยืนยันปิดงานเสมอ แม้เพิ่งบันทึกไปหมาด ๆ
    if (advance.confirm) {
      setConfirmVersion(result.version);
      setConfirmOpen(true);
      return;
    }

    await send(advance.status, undefined, result.version);
  }
  function discardBeforeAdvance() {
    setGuardOpen(false);
    setGuardError(null);
    editorRef.current?.reset();

    if (!advance) return;

    if (advance.confirm) {
      setConfirmVersion(null);
      setConfirmOpen(true);
      return;
    }

    void send(advance.status);
  }

  async function confirmDelivered() {
    const ok = await send(
      "delivered",
      undefined,
      confirmVersion ?? undefined,
    );
    if (ok) {
      setConfirmOpen(false);
      setConfirmVersion(null);
    }
  }

  function openCancel() {
    setCancelReason("");
    setCancelError(null);
    setError(null);
    setCancelOpen(true);
  }

  async function submitCancel() {
    if (order.status === "delivering" && cancelReason.trim().length === 0) {
      setCancelError("การยกเลิกหลังเริ่มส่งต้องระบุเหตุผล");
      return;
    }

    setCancelError(null);
    const ok = await send("cancelled", cancelReason.trim() || undefined);

    if (ok) {
      setCancelOpen(false);
      setCancelReason("");
    }
  }

  const terminalMessage =
    order.status === "delivered"
      ? "ออเดอร์นี้ส่งสำเร็จแล้ว เปลี่ยนสถานะต่อไม่ได้"
      : order.status === "cancelled"
        ? "ออเดอร์นี้ถูกยกเลิกแล้ว เปลี่ยนสถานะต่อไม่ได้"
        : "ออเดอร์นี้อยู่ในสถานะที่เปลี่ยนต่อจากหน้านี้ไม่ได้";

  // ข้อความล่าสุดจากทั้งการบันทึกและการเปลี่ยนสถานะ — แสดงเหนือปุ่มใน sticky bar
  const stickyError = error ?? editorError;

  return (
    <>
      <header className="flex flex-col gap-4 border-b border-line pb-5">
        <div className="flex items-start justify-between gap-3">
          <Link className={navLink} href="/">
            ← กลับไปกระดาน
          </Link>

          {canCancel ? (
            <button
              suppressHydrationWarning
              type="button"
              onClick={openCancel}
              aria-haspopup="dialog"
              className={`${buttonSecondary} px-4`}
            >
              ตัวเลือก
            </button>
          ) : null}
        </div>

        <div className="flex flex-col gap-2">
          <div className="flex flex-wrap items-center gap-3">
            <span className="font-mono text-base text-ink-muted">
              {order.orderNumber}
            </span>
            <span className={orderStatusBadgeClass(order.status)}>
              {orderStatusLabels[order.status] ?? order.status}
            </span>
            <span className={paymentStatusBadgeClass(order.payment.status)}>
              {paymentStatusLabels[order.payment.status] ??
                order.payment.status}
            </span>
            {order.unmatched ? (
              <span className={badgeWarning}>จับเมนูไม่ได้</span>
            ) : null}
          </div>

          <div className="flex flex-wrap gap-x-4 gap-y-1">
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

          <p className={meta}>
            {order.source === "manual" ? "สร้างเองจากหน้าร้าน" : "จาก LINE"}
          </p>
        </div>
      </header>

      {order.unmatched ? (
        <p className={noticeInfo}>
          ข้อความนี้ไม่ได้ระบุเมนูที่ระบบรู้จัก ·
          ถ้าไม่มีรายการจริง ระบบใช้ข้อความต้นฉบับเป็นรายการเริ่มต้น
        </p>
      ) : null}

      {order.cancelledReason ? (
        <p className={noticeDanger}>
          เหตุผลที่ยกเลิก: {order.cancelledReason}
        </p>
      ) : null}

      {!advance ? <p className={noticeInfo}>{terminalMessage}</p> : null}

      <div className="flex flex-col gap-6 lg:grid lg:grid-cols-[minmax(0,1fr)_22rem] lg:items-start">
        <MessagesBlock order={order} />

        <div className="flex flex-col gap-6">
          {editable ? (
            <OrderEditor
              ref={editorRef}
              key={order.version}
              order={order}
              menus={menus}
              formId={FORM_ID}
              onDirtyChange={setDirty}
              onSavingChange={setSaving}
              onErrorChange={setEditorError}
            />
          ) : (
            <ReadOnlyItems order={order} />
          )}
        </div>

        <aside className="contents lg:sticky lg:top-6 lg:col-start-2 lg:row-span-2 lg:row-start-1 lg:flex lg:flex-col lg:gap-4">
          {advance ? (
            <div className="hidden lg:block">
              <StatusCard
                advance={advance}
                hint={ADVANCE_HINTS[order.status] ?? ""}
                formId={FORM_ID}
                editable={editable}
                dirty={dirty}
                busy={busy}
                saving={saving}
                error={stickyError}
                onAdvance={handleAdvance}
              />
            </div>
          ) : null}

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
          <HistoryBlock order={order} />
        ) : null}
      </div>

      {advance ? (
        <div className="fixed inset-x-0 bottom-0 z-30 border-t border-line bg-surface/95 px-4 pt-3 pb-[calc(0.75rem_+_env(safe-area-inset-bottom))] backdrop-blur lg:hidden">
          <div className="mx-auto flex w-full max-w-3xl flex-col gap-2">
            {stickyError ? (
              <p role="alert" className={noticeDanger}>
                {stickyError}
              </p>
            ) : null}

            <div className="flex gap-2">
              {editable ? (
                <button
                  suppressHydrationWarning
                  type="submit"
                  form={FORM_ID}
                  disabled={!dirty || saving || busy !== null}
                  className={`${buttonSecondary} flex-1`}
                >
                  {saving ? "กำลังบันทึก..." : "บันทึกการแก้ไข"}
                </button>
              ) : null}

              <button
                suppressHydrationWarning
                type="button"
                onClick={handleAdvance}
                disabled={busy !== null || saving}
                className={`${buttonPrimary} flex-1`}
              >
                {busy === advance.status ? advance.busyLabel : advance.label}
              </button>
            </div>
          </div>
        </div>
      ) : null}

      <ConfirmDialog
        open={guardOpen}
        title="ยังไม่ได้บันทึกการแก้ไข"
        description="ต้องการบันทึกก่อนเปลี่ยนสถานะหรือไม่"
        confirmLabel="บันทึกก่อน"
        cancelLabel="ยกเลิก"
        alternate={{
          label: "ทิ้งการแก้ไข",
          onClick: discardBeforeAdvance,
        }}
        busy={saving}
        busyLabel="กำลังบันทึก..."
        error={guardError}
        onConfirm={() => void saveBeforeAdvance()}
        onCancel={() => {
          setGuardOpen(false);
          setGuardError(null);
        }}
      />

      <ConfirmDialog
        open={confirmOpen}
        title="ปิดงานใบนี้?"
        description="ส่งสำเร็จแล้วจะเปลี่ยนสถานะต่อไม่ได้"
        confirmLabel="ส่งสำเร็จ"
        busyLabel="กำลังปิดงาน..."
        busy={busy === "delivered"}
        error={error}
        onConfirm={() => void confirmDelivered()}
        onCancel={() => {
          setConfirmOpen(false);
          setConfirmVersion(null);
          setError(null);
        }}
      />

      <ConfirmDialog
        open={cancelOpen}
        title={
          order.status === "delivering"
            ? "ยกเลิกหลังเริ่มส่ง?"
            : "ยกเลิกออเดอร์?"
        }
        description={
          order.status === "delivering"
            ? "ใบนี้เริ่มส่งแล้ว ต้องระบุเหตุผลและทำได้เฉพาะ Super Admin"
            : "ยกเลิกแล้วเปลี่ยนสถานะต่อไม่ได้ และไม่ถูกนับเป็นยอดขาย"
        }
        confirmLabel="ยกเลิกออเดอร์"
        cancelLabel="ไม่ยกเลิก"
        destructive
        busy={busy === "cancelled"}
        busyLabel="กำลังยกเลิก..."
        error={cancelError ?? error}
        reason={
          order.status === "delivering"
            ? {
                label: "เหตุผลที่ยกเลิก",
                value: cancelReason,
                onChange: setCancelReason,
                placeholder: "ต้องระบุ เพื่อให้ตรวจย้อนหลังได้",
                required: true,
              }
            : undefined
        }
        onConfirm={() => void submitCancel()}
        onCancel={() => {
          setCancelOpen(false);
          setCancelReason("");
          setCancelError(null);
          setError(null);
        }}
      />
    </>
  );
}

function MessagesBlock({ order }: { order: EditableOrder }) {
  return (
    <section className="flex flex-col gap-3">
      <h2 className={h2}>ข้อความต้นฉบับ</h2>

      {order.messages.length === 0 ? (
        <p className={emptyState}>
          สร้างเองจากหน้าร้าน · ไม่มีข้อความจากลูกค้า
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
                ส่งเมื่อ {formatTimestamp(message.sentAt)}
              </time>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

function ReadOnlyItems({ order }: { order: EditableOrder }) {
  const total = order.items.reduce(
    (sum, item) => sum + (item.lineTotal ?? 0),
    0,
  );

  return (
    <>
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
                  {item.options.length > 0 ? (
                    <span className="mt-1 block text-sm text-ink-muted">
                      {item.options.join(" · ")}
                    </span>
                  ) : null}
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
    </>
  );
}

function HistoryBlock({ order }: { order: EditableOrder }) {
  return (
    <section className="lg:col-start-1 lg:row-start-3">
      <details className={`${card} group`}>
        <summary className="flex min-h-12 cursor-pointer list-none items-center justify-between gap-3 text-base font-semibold text-ink">
          <span>ประวัติสถานะ</span>
          <span className="flex items-center gap-2 text-sm font-normal text-ink-muted">
            {order.history.length} รายการ
            <span
              aria-hidden="true"
              className="transition-transform group-open:rotate-180"
            >
              ▾
            </span>
          </span>
        </summary>

        <ul className="mt-3 flex flex-col gap-2">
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
      </details>
    </section>
  );
}

function StatusCard({
  advance,
  hint,
  formId,
  editable,
  dirty,
  busy,
  saving,
  error,
  onAdvance,
}: {
  advance: AdvanceStep;
  hint: string;
  formId: string;
  editable: boolean;
  dirty: boolean;
  busy: string | null;
  saving: boolean;
  error: string | null;
  onAdvance: () => void;
}) {
  return (
    <section className={`${card} flex flex-col gap-4`}>
      <h2 className={h2}>จัดการสถานะ</h2>

      <button
        suppressHydrationWarning
        type="button"
        onClick={onAdvance}
        disabled={busy !== null || saving}
        className={`${buttonPrimary} w-full`}
      >
        {busy === advance.status ? advance.busyLabel : advance.label}
      </button>

      {editable ? (
        <button
          suppressHydrationWarning
          type="submit"
          form={formId}
          disabled={!dirty || saving || busy !== null}
          className={`${buttonSecondary} w-full`}
        >
          {saving ? "กำลังบันทึก..." : "บันทึกการแก้ไข"}
        </button>
      ) : null}

      <p className={meta}>{hint}</p>

      {error ? (
        <p role="alert" className={noticeDanger}>
          {error}
        </p>
      ) : null}
    </section>
  );
}
