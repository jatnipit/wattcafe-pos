"use client";

import { useState } from "react";

import {
  buttonPrimary,
  cardMuted,
  meta,
  noticeDanger,
  noticeSuccess,
} from "@/src/ui/styles";

type IssueResponse = {
  code?: string;
  expiresAt?: string;
  error?: { message?: string };
};

const expiresFormat = new Intl.DateTimeFormat("th-TH", {
  timeZone: "Asia/Bangkok",
  hour: "2-digit",
  minute: "2-digit",
});

/** ขอรหัสผูก LINE ใหม่แล้วแสดงให้ผู้ใช้พิมพ์ในแชต OA */
export function LineLinkCodePanel() {
  const [busy, setBusy] = useState(false);
  const [code, setCode] = useState<string | null>(null);
  const [expiresAt, setExpiresAt] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  async function issueCode() {
    setBusy(true);
    setError(null);

    try {
      const response = await fetch("/api/account/line-code", {
        method: "POST",
      });
      const data = (await response.json()) as IssueResponse;

      if (!response.ok || !data.code || !data.expiresAt) {
        setCode(null);
        setExpiresAt(null);
        setError(data.error?.message ?? "สร้างรหัสไม่สำเร็จ");
        return;
      }

      setCode(data.code);
      setExpiresAt(data.expiresAt);
    } catch {
      setCode(null);
      setExpiresAt(null);
      setError("เชื่อมต่อเซิร์ฟเวอร์ไม่ได้");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="flex flex-col gap-4">
      {code ? (
        <div className={`${noticeSuccess} flex flex-col gap-2`}>
          <span className="text-base font-semibold">รหัสของคุณ</span>
          <span className="font-mono text-3xl font-bold tracking-[0.3em]">
            {code}
          </span>
          <span className="text-base">
            ส่งข้อความในแชต OA ว่า{" "}
            <span className="font-mono font-semibold">ผูก {code}</span>
          </span>
          {expiresAt ? (
            <span className={meta}>
              ใช้ได้ถึง {expiresFormat.format(new Date(expiresAt))} น. ·
              ใช้ได้ครั้งเดียว
            </span>
          ) : null}
        </div>
      ) : (
        <p className={cardMuted}>
          รหัสมีอายุ 10 นาที ใช้ได้ครั้งเดียว และการสร้างรหัสใหม่จะยกเลิกรหัสเดิม
        </p>
      )}

      {error ? (
        <p role="alert" className={noticeDanger}>
          {error}
        </p>
      ) : null}

      <button
        suppressHydrationWarning
        type="button"
        onClick={issueCode}
        disabled={busy}
        className={`${buttonPrimary} w-full sm:w-auto`}
      >
        {busy ? "กำลังสร้างรหัส..." : code ? "สร้างรหัสใหม่" : "สร้างรหัสผูก LINE"}
      </button>
    </div>
  );
}
