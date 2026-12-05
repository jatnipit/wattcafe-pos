"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";

import {
  formatMoney,
  formatSatangInput,
  formatTimestamp,
  parseBahtInput,
} from "@/src/orders/format";
import type { EditableOrder, MenuChoice } from "@/src/orders/queries";

type DraftItem = {
  key: string;
  menuId: string | null;
  messageId: string | null;
  name: string;
  quantity: number;
  /** ราคาเป็นบาทในช่องกรอก ว่าง = ยังไม่ตั้งราคา */
  price: string;
  /** ชื่อตัวเลือกคั่นด้วย comma */
  options: string;
};

type ApiResponse = {
  order?: { version?: number };
  error?: { code?: string; message?: string };
};

let itemKeyCounter = 0;

function nextItemKey(): string {
  itemKeyCounter += 1;
  return `item-${itemKeyCounter}`;
}

function toDraftItem(item: EditableOrder["items"][number]): DraftItem {
  return {
    key: nextItemKey(),
    menuId: item.menuId,
    messageId: item.messageId,
    name: item.name,
    quantity: item.quantity,
    price: formatSatangInput(item.unitPrice),
    options: item.options.join(", "),
  };
}

function parseOptionNames(value: string): { name: string }[] {
  return value
    .split(",")
    .map((part) => part.trim())
    .filter((part) => part.length > 0)
    .map((name) => ({ name }));
}

const inputClass =
  "w-full rounded-md border border-zinc-300 bg-white px-3 py-2 text-sm dark:border-zinc-700 dark:bg-zinc-900";

export function OrderEditor({
  order,
  menus,
}: {
  order: EditableOrder;
  menus: MenuChoice[];
}) {
  const router = useRouter();

  const [version, setVersion] = useState(order.version);
  const [customerName, setCustomerName] = useState(order.customerName ?? "");
  const [address, setAddress] = useState(order.address ?? "");
  const [note, setNote] = useState(order.note ?? "");
  const [items, setItems] = useState<DraftItem[]>(() =>
    order.items.map(toDraftItem),
  );
  const [busy, setBusy] = useState<"save" | "confirm" | "delete" | null>(
    null,
  );
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const total = items.reduce((sum, item) => {
    const price = parseBahtInput(item.price);
    return sum + item.quantity * (price ?? 0);
  }, 0);

  function updateItem(key: string, patch: Partial<DraftItem>) {
    setItems((current) =>
      current.map((item) =>
        item.key === key ? { ...item, ...patch } : item,
      ),
    );
  }

  function handleMenuChange(key: string, menuId: string) {
    const menu = menus.find((entry) => entry.id === menuId);
    if (!menu) {
      updateItem(key, { menuId: null });
      return;
    }

    updateItem(key, {
      menuId: menu.id,
      name: menu.name,
      price: formatSatangInput(menu.basePrice),
    });
  }

  function addItem() {
    setItems((current) => [
      ...current,
      {
        key: nextItemKey(),
        menuId: null,
        messageId: null,
        name: "",
        quantity: 1,
        price: "",
        options: "",
      },
    ]);
  }

  function removeItem(key: string) {
    setItems((current) => current.filter((item) => item.key !== key));
  }

  function buildBody() {
    return {
      version,
      customerName,
      address,
      note,
      items: items.map((item) => ({
        menuId: item.menuId,
        messageId: item.messageId,
        name: item.name,
        quantity: item.quantity,
        unitPrice: parseBahtInput(item.price),
        options: parseOptionNames(item.options),
      })),
    };
  }

  /** บันทึกแล้วคืน version ใหม่ หรือ null เมื่อไม่สำเร็จ */
  async function persist(): Promise<number | null> {
    const response = await fetch(`/api/orders/${order.id}`, {
      method: "PATCH",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(buildBody()),
    });

    const data = (await response.json()) as ApiResponse;

    if (!response.ok) {
      setError(data.error?.message ?? "บันทึกไม่สำเร็จ");
      return null;
    }

    const nextVersion = data.order?.version;
    if (typeof nextVersion !== "number") {
      setError("คำตอบจากเซิร์ฟเวอร์ไม่ถูกต้อง");
      return null;
    }

    setVersion(nextVersion);
    return nextVersion;
  }

  async function handleSave() {
    setBusy("save");
    setError(null);
    setNotice(null);

    try {
      const nextVersion = await persist();
      if (nextVersion !== null) {
        setNotice("บันทึกแล้ว");
        router.refresh();
      }
    } catch {
      setError("เชื่อมต่อเซิร์ฟเวอร์ไม่ได้");
    } finally {
      setBusy(null);
    }
  }

  async function handleConfirm() {
    setBusy("confirm");
    setError(null);
    setNotice(null);

    try {
      const nextVersion = await persist();
      if (nextVersion === null) return;

      const response = await fetch(`/api/orders/${order.id}/confirm`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ version: nextVersion }),
      });

      const data = (await response.json()) as ApiResponse;

      if (!response.ok) {
        setError(data.error?.message ?? "ยืนยันออเดอร์ไม่สำเร็จ");
        return;
      }

      router.push("/");
      router.refresh();
    } catch {
      setError("เชื่อมต่อเซิร์ฟเวอร์ไม่ได้");
    } finally {
      setBusy(null);
    }
  }

  async function handleDelete() {
    if (
      !window.confirm(
        "ย้ายออเดอร์นี้ไปถังขยะ? ใบจะหายจากกระดานแต่กู้คืนได้จนถึงรอบล้างถัดไป",
      )
    ) {
      return;
    }

    setBusy("delete");
    setError(null);
    setNotice(null);

    try {
      const response = await fetch(`/api/orders/${order.id}`, {
        method: "DELETE",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ version }),
      });

      const data = (await response.json()) as ApiResponse;

      if (!response.ok) {
        setError(data.error?.message ?? "ลบออเดอร์ไม่สำเร็จ");
        return;
      }

      router.push("/");
      router.refresh();
    } catch {
      setError("เชื่อมต่อเซิร์ฟเวอร์ไม่ได้");
    } finally {
      setBusy(null);
    }
  }

  return (
    <div className="flex flex-col gap-6">
      <section className="flex flex-col gap-3">
        <h2 className="text-lg font-semibold text-zinc-900 dark:text-zinc-50">
          ข้อมูลลูกค้า
        </h2>

        <div className="grid gap-3 sm:grid-cols-2">
          <label className="flex flex-col gap-1 text-sm">
            <span className="font-medium">ชื่อลูกค้า</span>
            <input
              value={customerName}
              onChange={(event) => setCustomerName(event.target.value)}
              maxLength={120}
              placeholder="ไม่บังคับ"
              className={inputClass}
            />
          </label>

          <label className="flex flex-col gap-1 text-sm">
            <span className="font-medium">ที่อยู่จัดส่ง</span>
            <input
              value={address}
              onChange={(event) => setAddress(event.target.value)}
              maxLength={500}
              placeholder="เช่น 99/349"
              className={inputClass}
            />
          </label>
        </div>

        <label className="flex flex-col gap-1 text-sm">
          <span className="font-medium">หมายเหตุ</span>
          <textarea
            value={note}
            onChange={(event) => setNote(event.target.value)}
            maxLength={500}
            rows={2}
            placeholder="ไม่บังคับ"
            className={inputClass}
          />
        </label>
      </section>

      {order.messages.length > 0 ? (
        <section className="flex flex-col gap-2">
          <h2 className="text-lg font-semibold text-zinc-900 dark:text-zinc-50">
            ข้อความต้นฉบับ
          </h2>
          <ul className="flex flex-col gap-2">
            {order.messages.map((message) => (
              <li
                key={message.id}
                className="rounded-lg bg-zinc-50 px-3 py-2 dark:bg-zinc-900"
              >
                <p className="whitespace-pre-wrap text-sm text-zinc-800 dark:text-zinc-200">
                  {message.body}
                </p>
                <time
                  dateTime={message.sentAt}
                  className="mt-1 block text-[11px] text-zinc-400"
                >
                  ส่งเมื่อ {formatTimestamp(message.sentAt)}
                </time>
              </li>
            ))}
          </ul>
        </section>
      ) : (
        <p className="rounded-lg border border-dashed border-zinc-300 px-4 py-3 text-sm text-zinc-500 dark:border-zinc-700">
          ออเดอร์นี้สร้างเองจากหน้าร้าน ไม่มีข้อความจากลูกค้า
        </p>
      )}

      <section className="flex flex-col gap-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="text-lg font-semibold text-zinc-900 dark:text-zinc-50">
            รายการ ({items.length})
          </h2>
          <button
            type="button"
            onClick={addItem}
            className="rounded-md border border-zinc-300 px-3 py-1.5 text-sm font-medium hover:bg-zinc-100 dark:border-zinc-700 dark:hover:bg-zinc-900"
          >
            + เพิ่มรายการ
          </button>
        </div>

        {items.length === 0 ? (
          <p className="rounded-lg border border-zinc-200 px-4 py-4 text-sm text-zinc-500 dark:border-zinc-800">
            ยังไม่มีรายการ · ตอนยืนยันระบบจะเติมรายการเดียวจากข้อความต้นฉบับ
            ด้วยราคาเริ่มต้น
          </p>
        ) : (
          <ul className="flex flex-col gap-3">
            {items.map((item, index) => (
              <li
                key={item.key}
                className="flex flex-col gap-3 rounded-xl border border-zinc-200 p-4 dark:border-zinc-800"
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-medium text-zinc-500">
                    รายการที่ {index + 1}
                  </span>
                  <button
                    type="button"
                    onClick={() => removeItem(item.key)}
                    className="text-xs text-red-600 hover:underline dark:text-red-400"
                  >
                    ลบรายการ
                  </button>
                </div>

                <label className="flex flex-col gap-1 text-sm">
                  <span className="font-medium">เมนูจากแคตตาล็อก</span>
                  <select
                    value={item.menuId ?? ""}
                    onChange={(event) =>
                      handleMenuChange(item.key, event.target.value)
                    }
                    className={inputClass}
                  >
                    <option value="">พิมพ์ชื่อเอง</option>
                    {menus.map((menu) => (
                      <option
                        key={menu.id}
                        value={menu.id}
                        disabled={!menu.isAvailable}
                      >
                        {menu.name}
                        {menu.isAvailable ? "" : " (ปิดขาย)"}
                      </option>
                    ))}
                  </select>
                </label>

                <label className="flex flex-col gap-1 text-sm">
                  <span className="font-medium">ชื่อรายการ</span>
                  <input
                    value={item.name}
                    onChange={(event) =>
                      updateItem(item.key, {
                        name: event.target.value,
                        menuId: null,
                      })
                    }
                    maxLength={120}
                    placeholder="เช่น ชาไทยปั่น"
                    className={inputClass}
                  />
                </label>

                <div className="grid gap-3 sm:grid-cols-2">
                  <label className="flex flex-col gap-1 text-sm">
                    <span className="font-medium">จำนวน</span>
                    <input
                      type="number"
                      min={1}
                      max={99}
                      value={item.quantity}
                      onChange={(event) =>
                        updateItem(item.key, {
                          quantity: Math.max(
                            1,
                            Math.min(99, Number(event.target.value) || 1),
                          ),
                        })
                      }
                      className={inputClass}
                    />
                  </label>

                  <label className="flex flex-col gap-1 text-sm">
                    <span className="font-medium">ราคาต่อหน่วย (บาท)</span>
                    <input
                      inputMode="decimal"
                      value={item.price}
                      onChange={(event) =>
                        updateItem(item.key, { price: event.target.value })
                      }
                      placeholder="ว่าง = ใช้ราคาเริ่มต้น"
                      className={inputClass}
                    />
                  </label>
                </div>

                <label className="flex flex-col gap-1 text-sm">
                  <span className="font-medium">ตัวเลือก</span>
                  <input
                    value={item.options}
                    onChange={(event) =>
                      updateItem(item.key, { options: event.target.value })
                    }
                    placeholder="คั่นด้วย comma เช่น ปั่น, เย็น"
                    className={inputClass}
                  />
                </label>
              </li>
            ))}
          </ul>
        )}

        <div className="flex items-baseline justify-between rounded-lg bg-zinc-50 px-4 py-3 dark:bg-zinc-900">
          <span className="text-sm font-medium">ยอดรวมจากที่กรอก</span>
          <span className="text-lg font-semibold">{formatMoney(total)}</span>
        </div>
        <p className="text-xs text-zinc-500">
          รายการที่เว้นราคาว่างจะถูกเติมด้วยราคาเริ่มต้น (ราคาฐานต่ำสุดของเมนูที่เปิดขาย)
          ตอนกดยืนยัน
        </p>
      </section>

      {error ? (
        <p
          role="alert"
          className="rounded-lg border border-red-300 bg-red-50 px-4 py-3 text-sm text-red-800 dark:border-red-900 dark:bg-red-950 dark:text-red-200"
        >
          {error}
        </p>
      ) : null}

      {notice ? (
        <p
          role="status"
          className="rounded-lg border border-emerald-300 bg-emerald-50 px-4 py-3 text-sm text-emerald-900 dark:border-emerald-900 dark:bg-emerald-950 dark:text-emerald-200"
        >
          {notice}
        </p>
      ) : null}

      <div className="flex flex-col gap-3 sm:flex-row">
        <button
          type="button"
          onClick={handleSave}
          disabled={busy !== null}
          className="rounded-lg border border-zinc-300 px-4 py-2 text-sm font-medium hover:bg-zinc-100 disabled:cursor-not-allowed disabled:opacity-50 dark:border-zinc-700 dark:hover:bg-zinc-900"
        >
          {busy === "save" ? "กำลังบันทึก..." : "บันทึกไว้ก่อน"}
        </button>

        <button
          type="button"
          onClick={handleConfirm}
          disabled={busy !== null}
          className="rounded-lg bg-zinc-900 px-4 py-2 text-sm font-medium text-white hover:bg-zinc-700 disabled:cursor-not-allowed disabled:opacity-50 dark:bg-zinc-50 dark:text-zinc-900 dark:hover:bg-zinc-300"
        >
          {busy === "confirm" ? "กำลังยืนยัน..." : "ยืนยันออเดอร์"}
        </button>

        <button
          type="button"
          onClick={handleDelete}
          disabled={busy !== null}
          className="rounded-lg border border-red-300 px-4 py-2 text-sm font-medium text-red-700 hover:bg-red-50 disabled:cursor-not-allowed disabled:opacity-50 sm:ml-auto dark:border-red-900 dark:text-red-300 dark:hover:bg-red-950"
        >
          {busy === "delete" ? "กำลังย้าย..." : "ย้ายไปถังขยะ"}
        </button>
      </div>

      <p className="text-xs text-zinc-500">
        ใบที่ย้ายไปถังขยะยังกู้คืนได้จนถึงรอบล้างถัดไป และจะไม่ถูกนับบนกระดานหรือยอดขาย
      </p>
    </div>
  );
}
