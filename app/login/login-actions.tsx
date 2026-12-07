"use client";

import { useSearchParams } from "next/navigation";

import { buttonPrimary, noticeDanger } from "@/src/ui/styles";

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
        <p role="alert" className={noticeDanger}>
          {ERROR_MESSAGES[error] ?? "ล็อกอินไม่สำเร็จ ลองอีกครั้ง"}
        </p>
      ) : null}

      {/* route handler ไม่ใช่หน้าเพจ จึงใช้ <a> ไม่ใช่ <Link> */}
      <a href={href} className={`${buttonPrimary} w-full`}>
        ดำเนินการต่อด้วย Google
      </a>
    </div>
  );
}
