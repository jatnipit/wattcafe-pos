"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";

import { buttonPrimary } from "@/src/ui/styles";

type CreateResponse = {
  order?: { id?: string };
  error?: { message?: string };
};

/** สร้างออเดอร์ร่างเปล่าแล้วพาไปหน้าจอแก้ไข/ยืนยัน */
export function NewOrderButton() {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function createOrder() {
    setBusy(true);
    setError(null);

    try {
      const response = await fetch("/api/orders", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ items: [] }),
      });

      const data = (await response.json()) as CreateResponse;

      if (!response.ok || !data.order?.id) {
        setError(data.error?.message ?? "สร้างออเดอร์ไม่สำเร็จ");
        return;
      }

      router.push(`/orders/${data.order.id}`);
    } catch {
      setError("เชื่อมต่อเซิร์ฟเวอร์ไม่ได้");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="flex w-full flex-col gap-1 sm:w-auto sm:items-end">
      <button
        suppressHydrationWarning
        type="button"
        onClick={createOrder}
        disabled={busy}
        className={`${buttonPrimary} w-full sm:w-auto`}
      >
        {busy ? "กำลังสร้าง..." : "+ สร้างออเดอร์เอง"}
      </button>
      {error ? (
        <span className="text-sm text-danger" role="alert">
          {error}
        </span>
      ) : null}
    </div>
  );
}
