"use client";

/**
 * กล่องยืนยันกลางของแอป
 *
 * ใช้ <dialog> ของเบราว์เซอร์เพื่อได้ focus trap, Esc และ backdrop ฟรี
 * โดยไม่ต้องเพิ่ม dependency ใหม่
 */

import { useEffect, useId, useRef } from "react";

import {
  buttonDanger,
  buttonPrimary,
  buttonSecondary,
  fieldLabel,
  h2,
  meta,
  noticeDanger,
  textarea,
} from "@/src/ui/styles";

type ReasonField = {
  label: string;
  value: string;
  onChange: (value: string) => void;
  placeholder?: string;
  required?: boolean;
};

type Props = {
  open: boolean;
  title: string;
  description?: string;
  confirmLabel: string;
  cancelLabel?: string;
  busyLabel?: string;
  busy?: boolean;
  destructive?: boolean;
  error?: string | null;
  reason?: ReasonField;
  /** ทางเลือกที่สาม เช่น "ทิ้งการแก้ไข" ในกล่องเตือนงานที่ยังไม่บันทึก */
  alternate?: { label: string; onClick: () => void };
  onConfirm: () => void;
  onCancel: () => void;
};

export function ConfirmDialog({
  open,
  title,
  description,
  confirmLabel,
  cancelLabel = "ไม่ใช่ตอนนี้",
  busyLabel,
  busy = false,
  destructive = false,
  error,
  reason,
  alternate,
  onConfirm,
  onCancel,
}: Props) {
  const ref = useRef<HTMLDialogElement>(null);
  const titleId = useId();

  useEffect(() => {
    const dialog = ref.current;
    if (!dialog) return;

    if (open && !dialog.open) dialog.showModal();
    if (!open && dialog.open) dialog.close();
  }, [open]);

  return (
    <dialog
      ref={ref}
      aria-labelledby={titleId}
      onCancel={(event) => {
        event.preventDefault();
        if (!busy) onCancel();
      }}
      onClick={(event) => {
        // คลิกฉากหลัง = ยกเลิก
        if (event.target === ref.current && !busy) onCancel();
      }}
      className="m-auto max-h-[calc(100dvh_-_2rem)] w-[min(28rem,calc(100vw_-_2rem))] overflow-y-auto rounded-xl border border-line bg-surface p-0 text-ink backdrop:bg-ink/40"
    >
      <div className="flex flex-col gap-4 p-5">
        <div className="flex flex-col gap-1">
          <h2 id={titleId} className={h2}>
            {title}
          </h2>
          {description ? <p className={meta}>{description}</p> : null}
        </div>

        {reason ? (
          <label className="flex flex-col gap-1.5">
            <span className={fieldLabel}>
              {reason.label}
              {reason.required ? " *" : ""}
            </span>
            <textarea
              value={reason.value}
              onChange={(event) => reason.onChange(event.target.value)}
              placeholder={reason.placeholder}
              rows={3}
              maxLength={500}
              className={textarea}
            />
          </label>
        ) : null}

        {error ? (
          <p role="alert" className={noticeDanger}>
            {error}
          </p>
        ) : null}

        <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
          <button
            type="button"
            onClick={onCancel}
            disabled={busy}
            className={buttonSecondary}
          >
            {cancelLabel}
          </button>
          {alternate ? (
            <button
              type="button"
              onClick={alternate.onClick}
              disabled={busy}
              className={buttonDanger}
            >
              {alternate.label}
            </button>
          ) : null}
          <button
            type="button"
            onClick={onConfirm}
            disabled={busy}
            className={destructive ? buttonDanger : buttonPrimary}
          >
            {busy ? (busyLabel ?? "กำลังทำ...") : confirmLabel}
          </button>
        </div>
      </div>
    </dialog>
  );
}
