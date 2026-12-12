"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";

import { ADVANCE_BY_STATUS, postTransition } from "@/src/orders/advance";
import { ConfirmDialog } from "@/src/ui/confirm-dialog";
import { buttonPrimary, noticeDanger } from "@/src/ui/styles";

type Props = {
  orderId: string;
  status: string;
  version: number;
};

/** หน่วงก่อน refresh เพื่อให้ผู้ใช้เห็นข้อความผิดพลาดบนการ์ดก่อนข้อมูลเปลี่ยน */
const REFRESH_DELAY_MS = 1_500;

/**
 * ปุ่มเปลี่ยนสถานะหลักบนการ์ดกระดาน — แตะครั้งเดียวตาม NFR-002
 *
 * ใบ received เปลี่ยนทันที ใบ delivering ยืนยันก่อนเพราะเป็นสถานะสุดท้าย
 * ถ้าได้ 409 หรือเน็ตหลุด แสดงข้อความบนการ์ดใบนั้นแล้วค่อยโหลดข้อมูลใหม่
 * ไม่เปิด modal และไม่เลื่อน scroll
 */
export function BoardAdvanceButton({ orderId, status, version }: Props) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [confirming, setConfirming] = useState(false);

  const advance = ADVANCE_BY_STATUS[status];
  if (!advance) return null;

  async function send() {
    setBusy(true);
    setError(null);

    const result = await postTransition({
      orderId,
      version,
      status: advance.status,
    });

    if (!result.ok) {
      setError(result.message);
      setConfirming(false);
      // ทั้ง 409 และเน็ตหลุดต้องได้ข้อมูลล่าสุด แต่ให้ข้อความอยู่บนจอก่อน
      window.setTimeout(() => router.refresh(), REFRESH_DELAY_MS);
      setBusy(false);
      return;
    }

    setConfirming(false);
    setBusy(false);
    router.refresh();
  }

  return (
    <div className="flex flex-col gap-2">
      <div className="grid grid-cols-2 items-center gap-2">
        <Link
          href={`/orders/${orderId}`}
          className="inline-flex min-h-12 items-center text-base font-medium text-ink-muted underline decoration-line underline-offset-4"
        >
          ดูรายละเอียด
        </Link>
        <button
          suppressHydrationWarning
          type="button"
          onClick={() => {
            if (advance.confirm) setConfirming(true);
            else void send();
          }}
          disabled={busy}
          className={`${buttonPrimary} w-full`}
        >
          {busy ? advance.busyLabel : advance.label}
        </button>
      </div>

      {error ? (
        <p role="alert" className={noticeDanger}>
          {error}
        </p>
      ) : null}

      <ConfirmDialog
        open={confirming}
        title="ปิดงานใบนี้?"
        description="ส่งสำเร็จแล้วจะเปลี่ยนสถานะต่อไม่ได้"
        confirmLabel="ส่งสำเร็จ"
        busyLabel="กำลังปิดงาน..."
        busy={busy}
        error={error}
        onConfirm={() => void send()}
        onCancel={() => {
          setConfirming(false);
          setError(null);
        }}
      />
    </div>
  );
}
