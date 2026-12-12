"use client";

import { useEffect, useRef, useState } from "react";

/**
 * pill แจ้งว่ามีออเดอร์ใหม่เข้ามาระหว่างกำลังอ่านแท็บ "ต้องทำ"
 *
 * กระดานเรียงเก่าสุดก่อน ใบใหม่จึงต่อท้ายและไม่ดันตำแหน่งที่อ่านอยู่
 * pill จะไม่ย้ายหน้าให้เองจนกว่าผู้ใช้จะกด และพาไปยังการ์ดใหม่ใบล่าสุด
 */
export function BoardNewOrdersPill({ orderIds }: { orderIds: string[] }) {
  const previousIds = useRef<string[] | null>(null);
  const [pendingIds, setPendingIds] = useState<string[]>([]);

  const signature = orderIds.join(",");

  useEffect(() => {
    const ids = signature === "" ? [] : signature.split(",");

    if (previousIds.current === null) {
      previousIds.current = ids;
      return;
    }

    const before = new Set(previousIds.current);
    const added = ids.filter((id) => !before.has(id));
    previousIds.current = ids;

    if (added.length > 0) {
      setPendingIds((current) => Array.from(new Set([...current, ...added])));
    }
  }, [signature]);

  if (pendingIds.length === 0) return null;

  function jumpToNewOrders() {
    const newestFirst = [...pendingIds].reverse();
    const target = newestFirst
      .map((id) => document.getElementById(`order-${id}`))
      .find((element): element is HTMLElement => element !== null);

    if (target) {
      target.scrollIntoView({ behavior: "smooth", block: "start" });
    } else {
      window.scrollTo({ top: 0, behavior: "smooth" });
    }

    setPendingIds([]);
  }

  return (
    <div
      role="status"
      className="pointer-events-none fixed inset-x-0 bottom-20 z-40 flex justify-center px-4"
    >
      <button
        type="button"
        onClick={jumpToNewOrders}
        className="pointer-events-auto inline-flex min-h-12 items-center gap-2 rounded-full bg-ink px-5 text-base font-semibold text-surface shadow-lg"
      >
        มีออเดอร์ใหม่ {pendingIds.length} ใบ
        <span aria-hidden="true">↓</span>
      </button>
    </div>
  );
}
