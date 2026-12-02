"use client";

import { useSearchParams } from "next/navigation";

const ERROR_MESSAGES: Record<string, string> = {
  oauth: "เริ่มขั้นตอนล็อกอินกับ Google ไม่สำเร็จ ลองอีกครั้ง",
  denied: "คุณยกเลิกการอนุญาตกับ Google",
  missing_code: "ไม่ได้รับรหัสยืนยันจาก Google ลองอีกครั้ง",
  exchange: "ยืนยัน session ไม่สำเร็จ ลองล็อกอินใหม่",
};

export function LoginActions() {
  const searchParams = useSearchParams();
  const next = searchParams.get("next");
  const error = searchParams.get("error");

  const href = next
    ? `/auth/login?next=${encodeURIComponent(next)}`
    : "/auth/login";

  return (
    <div className="flex flex-col gap-4">
      {error ? (
        <p
          role="alert"
          className="rounded-lg border border-red-300 bg-red-50 px-4 py-3 text-sm text-red-900 dark:border-red-900 dark:bg-red-950 dark:text-red-200"
        >
          {ERROR_MESSAGES[error] ?? "ล็อกอินไม่สำเร็จ ลองอีกครั้ง"}
        </p>
      ) : null}

      {/* route handler ไม่ใช่หน้าเพจ จึงใช้ <a> ไม่ใช่ <Link> */}
      <a
        href={href}
        className="rounded-lg bg-zinc-900 px-4 py-3 text-center text-sm font-medium text-white hover:bg-zinc-700 dark:bg-zinc-50 dark:text-zinc-900 dark:hover:bg-zinc-300"
      >
        ดำเนินการต่อด้วย Google
      </a>
    </div>
  );
}
