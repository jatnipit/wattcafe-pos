"use client";

import { createBrowserClient } from "@supabase/ssr";
import { useRouter } from "next/navigation";
import { useEffect } from "react";

/** realtime หลุดแล้วอย่างน้อยกระดานยังอัปเดตเองภายใน 30 วินาที */
const POLL_INTERVAL_MS = 30_000;
const DEBOUNCE_MS = 300;

/**
 * ฟังการเปลี่ยนแปลงของออเดอร์แล้ว refresh ข้อมูลฝั่งเซิร์ฟเวอร์
 *
 * ไม่พยายามคำนวณยอดหรือ merge ข้อมูลเอง เพราะกระดานมีรูปทรงข้อมูลที่ซับซ้อน
 * (ออเดอร์ + รายการ + ข้อความ) การให้ Server Component โหลดใหม่ทั้งก้อน
 * จึงตรงกับฐานข้อมูลเสมอ และไม่แตกเมื่อมี event หลายตัวพร้อมกัน
 */
export function BoardRealtime() {
  const router = useRouter();

  useEffect(() => {
    let debounceTimer: ReturnType<typeof setTimeout> | undefined;
    let unsubscribe: (() => void) | undefined;

    function refreshNow() {
      router.refresh();
    }

    function scheduleRefresh() {
      if (debounceTimer) clearTimeout(debounceTimer);
      debounceTimer = setTimeout(refreshNow, DEBOUNCE_MS);
    }

    // fallback: ทำงานเสมอ ไม่ได้แทน realtime แต่กันกรณี channel เงียบ
    const pollTimer = setInterval(refreshNow, POLL_INTERVAL_MS);

    function handleVisibility() {
      if (document.visibilityState === "visible") scheduleRefresh();
    }

    document.addEventListener("visibilitychange", handleVisibility);

    const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
    const anonKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;

    if (url && anonKey) {
      const supabase = createBrowserClient(url, anonKey);

      const channel = supabase
        .channel("board-changes")
        .on(
          "postgres_changes",
          { event: "*", schema: "public", table: "orders" },
          scheduleRefresh,
        )
        .on(
          "postgres_changes",
          { event: "*", schema: "public", table: "order_items" },
          scheduleRefresh,
        )
        .on(
          "postgres_changes",
          { event: "*", schema: "public", table: "messages" },
          scheduleRefresh,
        )
        .subscribe();

      unsubscribe = () => {
        void supabase.removeChannel(channel);
      };
    }

    return () => {
      document.removeEventListener("visibilitychange", handleVisibility);
      if (debounceTimer) clearTimeout(debounceTimer);
      clearInterval(pollTimer);
      unsubscribe?.();
    };
  }, [router]);

  return null;
}
