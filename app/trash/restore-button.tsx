"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";

type RestoreResponse = {
  order?: { id?: string };
  error?: { message?: string };
};

/** กู้คืนใบจากถังขยะแล้วรีเฟรชรายการฝั่งเซิร์ฟเวอร์ */
export function RestoreButton({ orderId }: { orderId: string }) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function restore() {
    setBusy(true);
    setError(null);

    try {
      const response = await fetch(`/api/orders/${orderId}/restore`, {
        method: "POST",
      });

      const data = (await response.json()) as RestoreResponse;

      if (!response.ok) {
        setError(data.error?.message ?? "กู้คืนไม่สำเร็จ");
        return;
      }

      router.refresh();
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
        onClick={restore}
        disabled={busy}
        className="rounded-lg border border-zinc-300 px-3 py-1.5 text-sm font-medium hover:bg-zinc-100 disabled:cursor-not-allowed disabled:opacity-50 dark:border-zinc-700 dark:hover:bg-zinc-900"
      >
        {busy ? "กำลังกู้คืน..." : "กู้คืน"}
      </button>
      {error ? (
        <span className="text-xs text-red-600 dark:text-red-400">{error}</span>
      ) : null}
    </div>
  );
}
