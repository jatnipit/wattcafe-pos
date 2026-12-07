"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";

import {
  buttonDanger,
  buttonPrimary,
  card,
  h2,
  noticeDanger,
  noticeInfo,
} from "@/src/ui/styles";

type Props = {
  orderId: string;
  status: string;
  version: number;
  viewerRole: "staff" | "super_admin";
};

type Advance = {
  status: "preparing" | "delivering" | "delivered";
  label: string;
  busyLabel: string;
};

const ADVANCE_BY_STATUS: Record<string, Advance> = {
  received: {
    status: "preparing",
    label: "เริ่มทำ (Preparing)",
    busyLabel: "กำลังเริ่มทำ...",
  },
  preparing: {
    status: "delivering",
    label: "เริ่มส่ง (Delivering)",
    busyLabel: "กำลังเริ่มส่ง...",
  },
  delivering: {
    status: "delivered",
    label: "ส่งสำเร็จ (Delivered)",
    busyLabel: "กำลังปิดงาน...",
  },
};

type TransitionResponse = {
  error?: { message?: string };
};

function canCancel(status: string, viewerRole: Props["viewerRole"]): boolean {
  if (status === "received" || status === "preparing") return true;
  if (status === "delivering") return viewerRole === "super_admin";
  return false;
}

export function OrderActions({ orderId, status, version, viewerRole }: Props) {
  const router = useRouter();
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const advance = ADVANCE_BY_STATUS[status];
  const showCancel = canCancel(status, viewerRole);

  async function send(toStatus: string, reason?: string) {
    setBusy(toStatus);
    setError(null);

    try {
      const response = await fetch(`/api/orders/${orderId}/transition`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ version, status: toStatus, reason }),
      });

      const data = (await response.json()) as TransitionResponse;

      if (!response.ok) {
        setError(data.error?.message ?? "เปลี่ยนสถานะไม่สำเร็จ");
        // version ไม่ตรงแสดงว่ามีคนอื่นเปลี่ยนไปแล้ว โหลดสถานะล่าสุดมาให้เห็น
        if (response.status === 409) router.refresh();
        return;
      }

      router.refresh();
    } catch {
      setError("เชื่อมต่อเซิร์ฟเวอร์ไม่ได้");
    } finally {
      setBusy(null);
    }
  }

  function handleCancel() {
    const answer = window.prompt(
      status === "delivering"
        ? "ยกเลิกหลังเริ่มส่ง ต้องระบุเหตุผล"
        : "เหตุผลที่ยกเลิก (ไม่บังคับ)",
      "",
    );

    if (answer === null) return;

    const reason = answer.trim();
    if (status === "delivering" && reason.length === 0) {
      setError("การยกเลิกหลังเริ่มส่งต้องระบุเหตุผล");
      return;
    }

    void send("cancelled", reason.length > 0 ? reason : undefined);
  }

  if (!advance && !showCancel) {
    return (
      <p className={noticeInfo}>
        {status === "delivered"
          ? "ออเดอร์นี้ส่งสำเร็จแล้ว เปลี่ยนสถานะต่อไม่ได้"
          : "ออเดอร์นี้ถูกยกเลิกแล้ว เปลี่ยนสถานะต่อไม่ได้"}
      </p>
    );
  }

  return (
    <section className={`${card} flex flex-col gap-4`}>
      <h2 className={h2}>จัดการสถานะ</h2>

      <div className="flex flex-col gap-3 sm:flex-row sm:flex-wrap">
        {advance ? (
          <button
            suppressHydrationWarning
            type="button"
            onClick={() => void send(advance.status)}
            disabled={busy !== null}
            className={`${buttonPrimary} w-full sm:w-auto`}
          >
            {busy === advance.status ? advance.busyLabel : advance.label}
          </button>
        ) : null}

        {showCancel ? (
          <button
            suppressHydrationWarning
            type="button"
            onClick={handleCancel}
            disabled={busy !== null}
            className={`${buttonDanger} w-full sm:w-auto`}
          >
            {busy === "cancelled" ? "กำลังยกเลิก..." : "ยกเลิกออเดอร์"}
          </button>
        ) : null}
      </div>

      {error ? (
        <p role="alert" className={noticeDanger}>
          {error}
        </p>
      ) : null}
    </section>
  );
}
