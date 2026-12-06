"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";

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
    <div className="flex flex-col items-end gap-1">
      <button
        suppressHydrationWarning
        type="button"
        onClick={createOrder}
        disabled={busy}
        className="rounded-lg border border-zinc-300 px-3 py-1.5 text-sm font-medium hover:bg-zinc-100 disabled:cursor-not-allowed disabled:opacity-50 dark:border-zinc-700 dark:hover:bg-zinc-900"
      >
        {busy ? "กำลังสร้าง..." : "+ สร้างออเดอร์เอง"}
      </button>
      {error ? (
        <span className="text-xs text-red-600 dark:text-red-400">{error}</span>
      ) : null}
    </div>
  );
}
