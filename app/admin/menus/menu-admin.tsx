"use client";

import { useRouter } from "next/navigation";
import { useState, type FormEvent } from "react";

import { formatSatangInput, parseBahtInput } from "@/src/orders/format";
import type {
  AdminMenu,
  AdminOptionGroup,
  AdminOptionValue,
  AdminPricedTerm,
  MenuAdminData,
} from "@/src/menus/admin";

type Requester = (
  method: string,
  url: string,
  body?: unknown,
) => Promise<boolean>;

type Shared = {
  request: Requester;
  busy: boolean;
};

const inputClass =
  "w-full rounded-md border border-zinc-300 bg-white px-3 py-2 text-sm dark:border-zinc-700 dark:bg-zinc-900";
const smallInputClass =
  "rounded-md border border-zinc-300 bg-white px-2 py-1 text-sm dark:border-zinc-700 dark:bg-zinc-900";
const primaryButtonClass =
  "rounded-lg bg-zinc-900 px-4 py-2 text-sm font-medium text-white hover:bg-zinc-700 disabled:cursor-not-allowed disabled:opacity-50 dark:bg-zinc-50 dark:text-zinc-900 dark:hover:bg-zinc-300";
const secondaryButtonClass =
  "rounded-lg border border-zinc-300 px-3 py-1.5 text-sm font-medium hover:bg-zinc-100 disabled:cursor-not-allowed disabled:opacity-50 dark:border-zinc-700 dark:hover:bg-zinc-900";
const dangerButtonClass =
  "rounded-lg border border-red-300 px-3 py-1.5 text-xs font-medium text-red-700 hover:bg-red-50 disabled:cursor-not-allowed disabled:opacity-50 dark:border-red-900 dark:text-red-300 dark:hover:bg-red-950";

function text(form: FormData, name: string): string {
  return String(form.get(name) ?? "").trim();
}

function bahtToSatang(value: string): number {
  return parseBahtInput(value) ?? 0;
}

export function MenuAdmin({ data }: { data: MenuAdminData }) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function request(
    method: string,
    url: string,
    body?: unknown,
  ): Promise<boolean> {
    setBusy(true);
    setError(null);

    try {
      const response = await fetch(url, {
        method,
        headers:
          body === undefined
            ? undefined
            : { "content-type": "application/json" },
        body: body === undefined ? undefined : JSON.stringify(body),
      });

      const payload = (await response.json().catch(() => ({}))) as {
        error?: { message?: string };
      };

      if (!response.ok) {
        setError(payload.error?.message ?? "ทำรายการไม่สำเร็จ");
        return false;
      }

      router.refresh();
      return true;
    } catch {
      setError("เชื่อมต่อเซิร์ฟเวอร์ไม่ได้");
      return false;
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="flex flex-col gap-10">
      {error ? (
        <p
          role="alert"
          className="rounded-lg border border-red-300 bg-red-50 px-4 py-3 text-sm text-red-800 dark:border-red-900 dark:bg-red-950 dark:text-red-200"
        >
          {error}
        </p>
      ) : null}

      <section className="flex flex-col gap-4">
        <h2 className="text-lg font-semibold text-zinc-900 dark:text-zinc-50">
          เมนู ({data.menus.length})
        </h2>

        <AddMenuForm request={request} busy={busy} />

        {data.menus.length === 0 ? (
          <p className="rounded-lg border border-zinc-200 px-4 py-6 text-center text-sm text-zinc-500 dark:border-zinc-800">
            ยังไม่มีเมนู
          </p>
        ) : (
          <ul className="flex flex-col gap-4">
            {data.menus.map((menu) => (
              <MenuCard
                key={menu.id}
                menu={menu}
                groups={data.optionGroups}
                request={request}
                busy={busy}
              />
            ))}
          </ul>
        )}
      </section>

      <section className="flex flex-col gap-4">
        <h2 className="text-lg font-semibold text-zinc-900 dark:text-zinc-50">
          กลุ่มตัวเลือก ({data.optionGroups.length})
        </h2>

        <AddGroupForm request={request} busy={busy} />

        {data.optionGroups.length === 0 ? (
          <p className="rounded-lg border border-zinc-200 px-4 py-6 text-center text-sm text-zinc-500 dark:border-zinc-800">
            ยังไม่มีกลุ่มตัวเลือก
          </p>
        ) : (
          <ul className="flex flex-col gap-4">
            {data.optionGroups.map((group) => (
              <GroupCard
                key={group.id}
                group={group}
                request={request}
                busy={busy}
              />
            ))}
          </ul>
        )}
      </section>
    </div>
  );
}

function AddMenuForm({ request, busy }: Shared) {
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = event.currentTarget;
    const data = new FormData(form);

    const ok = await request("POST", "/api/menus", {
      menus: [
        {
          name: text(data, "name"),
          basePrice: bahtToSatang(text(data, "price")),
        },
      ],
    });

    if (ok) form.reset();
  }

  return (
    <form
      onSubmit={submit}
      className="flex flex-col gap-3 rounded-xl border border-zinc-200 p-4 dark:border-zinc-800"
    >
      <p className="text-sm font-medium text-zinc-900 dark:text-zinc-50">
        เพิ่มเมนูใหม่
      </p>
      <div className="grid gap-3 sm:grid-cols-[2fr_1fr_auto] sm:items-end">
        <label className="flex flex-col gap-1 text-sm">
          <span className="font-medium">ชื่อเมนู</span>
          <input suppressHydrationWarning name="name" required maxLength={80} className={inputClass} />
        </label>
        <label className="flex flex-col gap-1 text-sm">
          <span className="font-medium">ราคา (บาท)</span>
          <input
            suppressHydrationWarning
            name="price"
            inputMode="decimal"
            placeholder="0"
            className={inputClass}
          />
        </label>
        <button suppressHydrationWarning type="submit" disabled={busy} className={primaryButtonClass}>
          เพิ่มเมนู
        </button>
      </div>
      <p className="text-xs text-zinc-500">
        ระบบจะสร้างคำเรียกจากชื่อเมนูให้อัตโนมัติ และข้อความถัดไปจะจับได้ทันที
      </p>
    </form>
  );
}

function MenuCard({
  menu,
  groups,
  request,
  busy,
}: Shared & { menu: AdminMenu; groups: AdminOptionGroup[] }) {
  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const data = new FormData(event.currentTarget);

    await request("PATCH", `/api/menus/${menu.id}`, {
      name: text(data, "name"),
      basePrice: bahtToSatang(text(data, "price")),
      isAvailable: data.get("isAvailable") === "on",
    });
  }

  async function remove() {
    if (
      !window.confirm(
        `ลบเมนู "${menu.name}"? ประวัติออเดอร์เดิมยังแสดงชื่อนี้อยู่`,
      )
    ) {
      return;
    }
    await request("DELETE", `/api/menus/${menu.id}`);
  }

  async function addTerm(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = event.currentTarget;
    const data = new FormData(form);

    const ok = await request("POST", "/api/priced-terms", {
      term: text(data, "term"),
      menuId: menu.id,
    });

    if (ok) form.reset();
  }

  async function removeTerm(term: AdminPricedTerm) {
    await request("DELETE", `/api/priced-terms/${term.id}`);
  }

  async function toggleGroup(groupId: string, linked: boolean) {
    if (linked) {
      await request(
        "DELETE",
        `/api/menus/${menu.id}/option-groups/${groupId}`,
      );
    } else {
      await request("POST", `/api/menus/${menu.id}/option-groups`, {
        optionGroupId: groupId,
      });
    }
  }

  return (
    <li className="flex flex-col gap-4 rounded-xl border border-zinc-200 bg-white px-4 py-4 shadow-sm dark:border-zinc-800 dark:bg-zinc-950">
      <form
        key={`${menu.id}-${menu.name}-${menu.basePrice}-${menu.isAvailable}`}
        onSubmit={save}
        className="grid gap-3 sm:grid-cols-[2fr_1fr_auto_auto] sm:items-end"
      >
        <label className="flex flex-col gap-1 text-sm">
          <span className="font-medium">ชื่อเมนู</span>
          <input
            suppressHydrationWarning
            name="name"
            defaultValue={menu.name}
            required
            maxLength={80}
            className={inputClass}
          />
        </label>
        <label className="flex flex-col gap-1 text-sm">
          <span className="font-medium">ราคา (บาท)</span>
          <input
            suppressHydrationWarning
            name="price"
            defaultValue={formatSatangInput(menu.basePrice)}
            inputMode="decimal"
            className={inputClass}
          />
        </label>
        <label className="flex items-center gap-2 pb-2 text-sm">
          <input
            suppressHydrationWarning
            type="checkbox"
            name="isAvailable"
            defaultChecked={menu.isAvailable}
          />
          <span>เปิดขาย</span>
        </label>
        <button suppressHydrationWarning type="submit" disabled={busy} className={secondaryButtonClass}>
          บันทึก
        </button>
      </form>

      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="flex flex-col gap-2">
          <p className="text-xs font-medium text-zinc-500">
            คำเรียกของเมนูนี้
          </p>
          <ul className="flex flex-wrap gap-2">
            {menu.terms.map((term) => (
              <li
                key={term.id}
                className="flex items-center gap-1 rounded-full bg-zinc-100 px-2 py-0.5 text-xs dark:bg-zinc-900"
              >
                <span>{term.term}</span>
                <button
                  suppressHydrationWarning
                  type="button"
                  onClick={() => removeTerm(term)}
                  disabled={busy}
                  aria-label={`ลบคำเรียก ${term.term}`}
                  className="text-zinc-500 hover:text-red-600 disabled:opacity-40"
                >
                  ×
                </button>
              </li>
            ))}
          </ul>
          <form onSubmit={addTerm} className="flex items-center gap-2">
            <input
              suppressHydrationWarning
              name="term"
              required
              maxLength={80}
              placeholder="เพิ่มคำเรียก"
              className={smallInputClass}
            />
            <button
              suppressHydrationWarning
              type="submit"
              disabled={busy}
              className={secondaryButtonClass}
            >
              เพิ่มคำ
            </button>
          </form>
        </div>

        <button
          suppressHydrationWarning
          type="button"
          onClick={remove}
          disabled={busy}
          className={dangerButtonClass}
        >
          ลบเมนู
        </button>
      </div>

      <div className="flex flex-col gap-2">
        <p className="text-xs font-medium text-zinc-500">
          กลุ่มตัวเลือกที่ใช้กับเมนูนี้
        </p>
        {groups.length === 0 ? (
          <p className="text-xs text-zinc-500">
            ยังไม่มีกลุ่มตัวเลือก สร้างด้านล่างก่อน
          </p>
        ) : (
          <ul className="flex flex-wrap gap-3">
            {groups.map((group) => {
              const linked = menu.optionGroupIds.includes(group.id);
              return (
                <li key={group.id}>
                  <label className="flex items-center gap-2 text-sm">
                    <input
                      suppressHydrationWarning
                      type="checkbox"
                      checked={linked}
                      disabled={busy}
                      onChange={(event) =>
                        toggleGroup(group.id, event.currentTarget.checked)
                      }
                    />
                    <span>{group.name}</span>
                  </label>
                </li>
              );
            })}
          </ul>
        )}
      </div>
    </li>
  );
}

function AddGroupForm({ request, busy }: Shared) {
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = event.currentTarget;
    const data = new FormData(form);

    const ok = await request("POST", "/api/option-groups", {
      name: text(data, "name"),
      isRequired: data.get("isRequired") === "on",
      minSelect: Number(text(data, "minSelect") || "0"),
      maxSelect: Number(text(data, "maxSelect") || "1"),
    });

    if (ok) form.reset();
  }

  return (
    <form
      onSubmit={submit}
      className="flex flex-col gap-3 rounded-xl border border-zinc-200 p-4 dark:border-zinc-800"
    >
      <p className="text-sm font-medium text-zinc-900 dark:text-zinc-50">
        เพิ่มกลุ่มตัวเลือก
      </p>
      <div className="grid gap-3 sm:grid-cols-[2fr_1fr_1fr_auto_auto] sm:items-end">
        <label className="flex flex-col gap-1 text-sm">
          <span className="font-medium">ชื่อกลุ่ม</span>
          <input suppressHydrationWarning name="name" required maxLength={80} className={inputClass} />
        </label>
        <label className="flex flex-col gap-1 text-sm">
          <span className="font-medium">เลือกต่ำสุด</span>
          <input
            suppressHydrationWarning
            name="minSelect"
            type="number"
            min={0}
            max={20}
            defaultValue={0}
            className={inputClass}
          />
        </label>
        <label className="flex flex-col gap-1 text-sm">
          <span className="font-medium">เลือกสูงสุด</span>
          <input
            suppressHydrationWarning
            name="maxSelect"
            type="number"
            min={1}
            max={20}
            defaultValue={1}
            className={inputClass}
          />
        </label>
        <label className="flex items-center gap-2 pb-2 text-sm">
          <input suppressHydrationWarning type="checkbox" name="isRequired" />
          <span>บังคับเลือก</span>
        </label>
        <button suppressHydrationWarning type="submit" disabled={busy} className={primaryButtonClass}>
          เพิ่มกลุ่ม
        </button>
      </div>
      <p className="text-xs text-zinc-500">
        กลุ่มที่บังคับเลือกต้องมีจำนวนขั้นต่ำอย่างน้อย 1 และจำนวนสูงสุดต้องไม่น้อยกว่าขั้นต่ำ
      </p>
    </form>
  );
}

function GroupCard({
  group,
  request,
  busy,
}: Shared & { group: AdminOptionGroup }) {
  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const data = new FormData(event.currentTarget);

    await request("PATCH", `/api/option-groups/${group.id}`, {
      name: text(data, "name"),
      isRequired: data.get("isRequired") === "on",
      minSelect: Number(text(data, "minSelect") || "0"),
      maxSelect: Number(text(data, "maxSelect") || "1"),
    });
  }

  async function remove() {
    if (
      !window.confirm(
        `ลบกลุ่ม "${group.name}" พร้อมค่าตัวเลือกและคำเรียกทั้งหมดในกลุ่ม?`,
      )
    ) {
      return;
    }
    await request("DELETE", `/api/option-groups/${group.id}`);
  }

  async function addValue(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = event.currentTarget;
    const data = new FormData(form);

    const ok = await request("POST", "/api/option-values", {
      optionGroupId: group.id,
      name: text(data, "name"),
      additionalPrice: bahtToSatang(text(data, "price")),
    });

    if (ok) form.reset();
  }

  return (
    <li className="flex flex-col gap-4 rounded-xl border border-zinc-200 bg-white px-4 py-4 shadow-sm dark:border-zinc-800 dark:bg-zinc-950">
      <form
        key={`${group.id}-${group.name}-${group.isRequired}-${group.minSelect}-${group.maxSelect}`}
        onSubmit={save}
        className="grid gap-3 sm:grid-cols-[2fr_1fr_1fr_auto_auto] sm:items-end"
      >
        <label className="flex flex-col gap-1 text-sm">
          <span className="font-medium">ชื่อกลุ่ม</span>
          <input
            suppressHydrationWarning
            name="name"
            defaultValue={group.name}
            required
            maxLength={80}
            className={inputClass}
          />
        </label>
        <label className="flex flex-col gap-1 text-sm">
          <span className="font-medium">เลือกต่ำสุด</span>
          <input
            suppressHydrationWarning
            name="minSelect"
            type="number"
            min={0}
            max={20}
            defaultValue={group.minSelect}
            className={inputClass}
          />
        </label>
        <label className="flex flex-col gap-1 text-sm">
          <span className="font-medium">เลือกสูงสุด</span>
          <input
            suppressHydrationWarning
            name="maxSelect"
            type="number"
            min={1}
            max={20}
            defaultValue={group.maxSelect}
            className={inputClass}
          />
        </label>
        <label className="flex items-center gap-2 pb-2 text-sm">
          <input
            suppressHydrationWarning
            type="checkbox"
            name="isRequired"
            defaultChecked={group.isRequired}
          />
          <span>บังคับเลือก</span>
        </label>
        <button suppressHydrationWarning type="submit" disabled={busy} className={secondaryButtonClass}>
          บันทึก
        </button>
      </form>

      <div className="flex flex-col gap-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <p className="text-xs font-medium text-zinc-500">
            ค่าตัวเลือก ({group.values.length})
          </p>
          <button
            suppressHydrationWarning
            type="button"
            onClick={remove}
            disabled={busy}
            className={dangerButtonClass}
          >
            ลบกลุ่ม
          </button>
        </div>

        {group.values.length === 0 ? (
          <p className="text-xs text-zinc-500">ยังไม่มีค่าตัวเลือก</p>
        ) : (
          <ul className="flex flex-col gap-3">
            {group.values.map((value) => (
              <ValueRow
                key={value.id}
                value={value}
                request={request}
                busy={busy}
              />
            ))}
          </ul>
        )}

        <form
          onSubmit={addValue}
          className="grid gap-2 sm:grid-cols-[2fr_1fr_auto] sm:items-end"
        >
          <label className="flex flex-col gap-1 text-xs">
            <span className="font-medium">เพิ่มค่าตัวเลือก</span>
            <input suppressHydrationWarning name="name" required maxLength={80} className={inputClass} />
          </label>
          <label className="flex flex-col gap-1 text-xs">
            <span className="font-medium">ราคาบวก (บาท)</span>
            <input
              suppressHydrationWarning
              name="price"
              inputMode="decimal"
              placeholder="0"
              className={inputClass}
            />
          </label>
          <button
            suppressHydrationWarning
            type="submit"
            disabled={busy}
            className={secondaryButtonClass}
          >
            เพิ่มค่า
          </button>
        </form>
      </div>
    </li>
  );
}

function ValueRow({
  value,
  request,
  busy,
}: Shared & { value: AdminOptionValue }) {
  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const data = new FormData(event.currentTarget);

    await request("PATCH", `/api/option-values/${value.id}`, {
      name: text(data, "name"),
      additionalPrice: bahtToSatang(text(data, "price")),
      isActive: data.get("isActive") === "on",
    });
  }

  async function remove() {
    if (!window.confirm(`ลบค่าตัวเลือก "${value.name}"?`)) return;
    await request("DELETE", `/api/option-values/${value.id}`);
  }

  async function addTerm(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = event.currentTarget;
    const data = new FormData(form);

    const ok = await request("POST", "/api/priced-terms", {
      term: text(data, "term"),
      optionValueId: value.id,
    });

    if (ok) form.reset();
  }

  return (
    <li className="flex flex-col gap-2 rounded-lg border border-zinc-200 px-3 py-3 dark:border-zinc-800">
      <form
        key={`${value.id}-${value.name}-${value.additionalPrice}-${value.isActive}`}
        onSubmit={save}
        className="grid gap-2 sm:grid-cols-[2fr_1fr_auto_auto_auto] sm:items-end"
      >
        <label className="flex flex-col gap-1 text-xs">
          <span className="font-medium">ชื่อค่า</span>
          <input
            suppressHydrationWarning
            name="name"
            defaultValue={value.name}
            required
            maxLength={80}
            className={smallInputClass}
          />
        </label>
        <label className="flex flex-col gap-1 text-xs">
          <span className="font-medium">ราคาบวก (บาท)</span>
          <input
            suppressHydrationWarning
            name="price"
            defaultValue={formatSatangInput(value.additionalPrice)}
            inputMode="decimal"
            className={smallInputClass}
          />
        </label>
        <label className="flex items-center gap-2 pb-1 text-xs">
          <input
            suppressHydrationWarning
            type="checkbox"
            name="isActive"
            defaultChecked={value.isActive}
          />
          <span>ใช้งาน</span>
        </label>
        <button
          suppressHydrationWarning
          type="submit"
          disabled={busy}
          className={secondaryButtonClass}
        >
          บันทึก
        </button>
        <button
          suppressHydrationWarning
          type="button"
          onClick={remove}
          disabled={busy}
          className={dangerButtonClass}
        >
          ลบ
        </button>
      </form>

      <div className="flex flex-wrap items-center gap-2">
        <span className="text-xs text-zinc-500">คำเรียก:</span>
        {value.terms.length === 0 ? (
          <span className="text-xs text-zinc-400">ยังไม่มี</span>
        ) : (
          <ul className="flex flex-wrap gap-2">
            {value.terms.map((term) => (
              <li
                key={term.id}
                className="flex items-center gap-1 rounded-full bg-zinc-100 px-2 py-0.5 text-xs dark:bg-zinc-900"
              >
                <span>{term.term}</span>
                <button
                  suppressHydrationWarning
                  type="button"
                  onClick={() => request("DELETE", `/api/priced-terms/${term.id}`)}
                  disabled={busy}
                  aria-label={`ลบคำเรียก ${term.term}`}
                  className="text-zinc-500 hover:text-red-600 disabled:opacity-40"
                >
                  ×
                </button>
              </li>
            ))}
          </ul>
        )}
        <form onSubmit={addTerm} className="flex items-center gap-1">
          <input
            suppressHydrationWarning
            name="term"
            required
            maxLength={80}
            placeholder="เพิ่มคำเรียก"
            className={smallInputClass}
          />
          <button
            suppressHydrationWarning
            type="submit"
            disabled={busy}
            className={secondaryButtonClass}
          >
            เพิ่ม
          </button>
        </form>
      </div>
    </li>
  );
}
