"use client";

import { useRouter } from "next/navigation";
import {
  forwardRef,
  useEffect,
  useImperativeHandle,
  useRef,
  useState,
} from "react";

import {
  formatMoney,
  formatSatangInput,
  parseBahtInput,
} from "@/src/orders/format";
import type { EditableOrder, MenuChoice } from "@/src/orders/queries";
import {
  buttonDanger,
  buttonSecondaryCompact,
  buttonDangerCompact,
  card,
  emptyState,
  fieldLabel,
  h2,
  input,
  meta,
  metaSoft,
  noticeDanger,
  noticeSuccess,
  sectionDivider,
  totalText,
} from "@/src/ui/styles";

type EditableItem = {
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

export type SaveResult = { version: number } | { error: string };

export type OrderEditorHandle = {
  /** บันทึกแล้วคืน version ใหม่ หรือข้อความผิดพลาดเมื่อไม่สำเร็จ */
  save: () => Promise<SaveResult>;
  /** คืนค่าฟอร์มกลับเป็นข้อมูลจากเซิร์ฟเวอร์ (ใช้ตอน "ทิ้งการแก้ไข") */
  reset: () => void;
};

let itemKeyCounter = 0;

function nextItemKey(): string {
  itemKeyCounter += 1;
  return `item-${itemKeyCounter}`;
}

function toEditableItem(item: EditableOrder["items"][number]): EditableItem {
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

function signatureOf(
  customerName: string,
  note: string,
  items: EditableItem[],
): string {
  return JSON.stringify({
    customerName,
    note,
    items: items.map((item) => ({
      menuId: item.menuId,
      messageId: item.messageId,
      name: item.name,
      quantity: item.quantity,
      price: item.price,
      options: item.options,
    })),
  });
}

/**
 * ตัวแก้ไขรายการออเดอร์
 *
 * ปุ่มบันทึกอยู่ใน sticky bar ของหน้า detail จึงผูกผ่าน `form` attribute
 * และรายงานสถานะ "มีการแก้ไขค้าง" ให้หน้าพ่อแม่เพื่อกันการเปลี่ยนสถานะ
 * โดยไม่ตั้งใจ
 */
export const OrderEditor = forwardRef<
  OrderEditorHandle,
  {
    order: EditableOrder;
    menus: MenuChoice[];
    formId: string;
    onDirtyChange?: (dirty: boolean) => void;
    onSavingChange?: (saving: boolean) => void;
    onErrorChange?: (message: string | null) => void;
  }
>(function OrderEditor(
  { order, menus, formId, onDirtyChange, onSavingChange, onErrorChange },
  ref,
) {
  const router = useRouter();

  const [version, setVersion] = useState(order.version);
  const [customerName, setCustomerName] = useState(order.customerName ?? "");
  const [note, setNote] = useState(order.note ?? "");
  const [items, setItems] = useState<EditableItem[]>(() =>
    order.items.map(toEditableItem),
  );
  const [busy, setBusy] = useState<"save" | "delete" | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  // เก็บลายเซ็นของข้อมูลตั้งต้นไว้เทียบว่ามีอะไรเปลี่ยนหรือยัง
  const baseline = useRef<string | null>(null);
  if (baseline.current === null) {
    baseline.current = signatureOf(customerName, note, items);
  }

  const signature = signatureOf(customerName, note, items);
  const dirty = signature !== baseline.current;

  useEffect(() => {
    onDirtyChange?.(dirty);
  }, [dirty, onDirtyChange]);

  const total = items.reduce((sum, item) => {
    const price = parseBahtInput(item.price);
    return sum + item.quantity * (price ?? 0);
  }, 0);

  function updateItem(key: string, patch: Partial<EditableItem>) {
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

  function reset() {
    const initialItems = order.items.map(toEditableItem);

    setCustomerName(order.customerName ?? "");
    setNote(order.note ?? "");
    setItems(initialItems);
    setError(null);
    setNotice(null);
    onErrorChange?.(null);
    baseline.current = signatureOf(
      order.customerName ?? "",
      order.note ?? "",
      initialItems,
    );
    onDirtyChange?.(false);
  }

  function buildBody() {
    return {
      version,
      customerName,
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

  async function handleSave(): Promise<SaveResult> {
    if (busy !== null) return { error: "กำลังบันทึกอยู่ กรุณารอสักครู่" };

    setBusy("save");
    onSavingChange?.(true);
    setError(null);
    setNotice(null);
    onErrorChange?.(null);

    try {
      const response = await fetch(`/api/orders/${order.id}`, {
        method: "PATCH",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(buildBody()),
      });

      const data = (await response.json()) as ApiResponse;

      if (!response.ok) {
        const message = data.error?.message ?? "บันทึกไม่สำเร็จ";
        setError(message);
        onErrorChange?.(message);
        return { error: message };
      }

      const nextVersion = data.order?.version;
      if (typeof nextVersion !== "number") {
        const message = "คำตอบจากเซิร์ฟเวอร์ไม่ถูกต้อง";
        setError(message);
        onErrorChange?.(message);
        return { error: message };
      }

      setVersion(nextVersion);
      baseline.current = signatureOf(customerName, note, items);
      setNotice("บันทึกแล้ว");
      onDirtyChange?.(false);
      onErrorChange?.(null);
      router.refresh();
      return { version: nextVersion };
    } catch {
      const message = "เชื่อมต่อเซิร์ฟเวอร์ไม่ได้";
      setError(message);
      onErrorChange?.(message);
      return { error: message };
    } finally {
      setBusy(null);
      onSavingChange?.(false);
    }
  }

  async function handleDelete() {
    if (
      !window.confirm(
        "ย้ายออเดอร์นี้ไปถังขยะ? ใบจะหายจากกระดานแต่กู้คืนได้ภายใน 45 วัน",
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

  useImperativeHandle(ref, () => ({ save: handleSave, reset }));

  return (
    <form
      id={formId}
      onSubmit={(event) => {
        event.preventDefault();
        void handleSave();
      }}
      className="flex flex-col gap-6"
    >
      <section className="flex flex-col gap-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className={h2}>รายการ ({items.length})</h2>
          <button
            suppressHydrationWarning
            type="button"
            onClick={addItem}
            className={buttonSecondaryCompact}
          >
            + เพิ่มรายการ
          </button>
        </div>

        {items.length === 0 ? (
          <p className={emptyState}>
            ยังไม่มีรายการ · เพิ่มรายการก่อนบันทึกเพื่อให้ยอดรวมถูกต้อง
          </p>
        ) : (
          <ul className="flex flex-col gap-4">
            {items.map((item, index) => (
              <li key={item.key} className={`${card} flex flex-col gap-4`}>
                <div className="flex items-center justify-between gap-2">
                  <span className={meta}>รายการที่ {index + 1}</span>
                  <button
                    suppressHydrationWarning
                    type="button"
                    onClick={() => removeItem(item.key)}
                    className={buttonDangerCompact}
                  >
                    ลบรายการ
                  </button>
                </div>

                <label className="flex flex-col gap-1.5">
                  <span className={fieldLabel}>เมนูจากแคตตาล็อก</span>
                  <select
                    suppressHydrationWarning
                    value={item.menuId ?? ""}
                    onChange={(event) =>
                      handleMenuChange(item.key, event.target.value)
                    }
                    className={input}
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

                <label className="flex flex-col gap-1.5">
                  <span className={fieldLabel}>ชื่อรายการ</span>
                  <input
                    suppressHydrationWarning
                    value={item.name}
                    onChange={(event) =>
                      updateItem(item.key, {
                        name: event.target.value,
                        menuId: null,
                      })
                    }
                    maxLength={120}
                    placeholder="เช่น ชาไทยปั่น"
                    className={input}
                  />
                </label>

                <div className="grid gap-4 sm:grid-cols-2">
                  <label className="flex flex-col gap-1.5">
                    <span className={fieldLabel}>จำนวน</span>
                    <input
                      suppressHydrationWarning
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
                      className={input}
                    />
                  </label>

                  <label className="flex flex-col gap-1.5">
                    <span className={fieldLabel}>ราคาต่อหน่วย (บาท)</span>
                    <input
                      suppressHydrationWarning
                      inputMode="decimal"
                      value={item.price}
                      onChange={(event) =>
                        updateItem(item.key, { price: event.target.value })
                      }
                      placeholder="ว่าง = ใช้ราคาเริ่มต้น"
                      className={input}
                    />
                  </label>
                </div>

                <label className="flex flex-col gap-1.5">
                  <span className={fieldLabel}>ตัวเลือก</span>
                  <input
                    suppressHydrationWarning
                    value={item.options}
                    onChange={(event) =>
                      updateItem(item.key, { options: event.target.value })
                    }
                    placeholder="คั่นด้วย comma เช่น ปั่น, เย็น"
                    className={input}
                  />
                </label>
              </li>
            ))}
          </ul>
        )}

        <div className="flex items-baseline justify-between rounded-xl bg-surface-muted px-4 py-3">
          <span className="text-base font-medium text-ink">
            ยอดรวมจากที่กรอก
          </span>
          <span className={totalText}>{formatMoney(total)}</span>
        </div>
        <p className={metaSoft}>
          ราคาที่เว้นว่างจะไม่ถูกนับในยอดรวมจนกว่าจะกรอกครบ
        </p>
      </section>

      <section className={`${card} flex flex-col gap-4`}>
        <h2 className={h2}>ข้อมูลลูกค้า</h2>

        <label className="flex flex-col gap-1.5">
          <span className={fieldLabel}>ชื่อลูกค้า</span>
          <input
            suppressHydrationWarning
            value={customerName}
            onChange={(event) => setCustomerName(event.target.value)}
            maxLength={120}
            placeholder="ไม่บังคับ"
            className={input}
          />
        </label>

        <label className="flex flex-col gap-1.5">
          <span className={fieldLabel}>หมายเหตุ</span>
          <textarea
            suppressHydrationWarning
            value={note}
            onChange={(event) => setNote(event.target.value)}
            maxLength={500}
            rows={2}
            placeholder="ไม่บังคับ"
            className={`${input} py-3`}
          />
        </label>
      </section>

      {error ? (
        <p role="alert" className={noticeDanger}>
          {error}
        </p>
      ) : null}

      {notice ? (
        <p role="status" className={noticeSuccess}>
          {notice}
        </p>
      ) : null}

      <div className={sectionDivider}>
        <button
          suppressHydrationWarning
          type="button"
          onClick={() => void handleDelete()}
          disabled={busy !== null}
          className={`${buttonDanger} w-full sm:w-auto`}
        >
          {busy === "delete" ? "กำลังย้าย..." : "ย้ายไปถังขยะ"}
        </button>
        <p className={`${metaSoft} mt-2`}>
          ใบที่ย้ายไปถังขยะยังกู้คืนได้ภายใน 45 วัน
          และจะไม่ถูกนับบนกระดานหรือยอดขาย
        </p>
      </div>
    </form>
  );
});
