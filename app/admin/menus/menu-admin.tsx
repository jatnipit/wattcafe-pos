"use client";

import { useRouter } from "next/navigation";
import {
  useRef,
  useState,
  type FormEvent,
  type KeyboardEvent,
} from "react";

import {
  formatMoney,
  formatSatangInput,
  parseBahtInput,
} from "@/src/orders/format";
import type {
  AdminMenu,
  AdminOptionGroup,
  AdminOptionValue,
  AdminPricedTerm,
  MenuAdminData,
} from "@/src/menus/admin";
import {
  badgeBrand,
  badgeNeutral,
  badgeSuccess,
  buttonDangerCompact,
  buttonPrimary,
  buttonSecondary,
  buttonSecondaryCompact,
  card,
  checkbox,
  emptyState,
  fieldLabel,
  input,
  meta,
  metaSoft,
  noticeDanger,
} from "@/src/ui/styles";

import {
  countMenusByAvailability,
  filterMenus,
  type MenuAvailabilityFilter,
} from "./menu-filter";

type AdminView = "menus" | "groups";

const VIEW_ORDER: AdminView[] = ["menus", "groups"];

const STATUS_FILTERS: Array<{
  value: MenuAvailabilityFilter;
  label: string;
}> = [
  { value: "all", label: "ทั้งหมด" },
  { value: "available", label: "เปิดขาย" },
  { value: "unavailable", label: "หยุดขาย" },
];

type Requester = (
  method: string,
  url: string,
  body?: unknown,
) => Promise<boolean>;

type Shared = {
  request: Requester;
  busy: boolean;
};

const chipClass =
  "flex max-w-full min-w-0 items-center gap-1 rounded-xl bg-brand-soft pl-3 text-sm text-brand-ink";

const chipRemoveClass =
  "inline-flex h-12 w-12 shrink-0 items-center justify-center rounded-lg text-brand-ink transition-colors hover:bg-danger-soft hover:text-danger disabled:opacity-40";

function toggleId(current: ReadonlySet<string>, id: string): ReadonlySet<string> {
  const next = new Set(current);
  if (next.has(id)) next.delete(id);
  else next.add(id);
  return next;
}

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
  const [view, setView] = useState<AdminView>("menus");
  const [query, setQuery] = useState("");
  const [availability, setAvailability] =
    useState<MenuAvailabilityFilter>("all");
  const [expandedMenuIds, setExpandedMenuIds] = useState<ReadonlySet<string>>(
    () => new Set(),
  );
  const [expandedGroupIds, setExpandedGroupIds] = useState<ReadonlySet<string>>(
    () => new Set(),
  );
  const [showAddMenu, setShowAddMenu] = useState(false);
  const [showAddGroup, setShowAddGroup] = useState(false);
  const tabRefs = useRef<Array<HTMLButtonElement | null>>([null, null]);

  const statusCounts = countMenusByAvailability(data.menus);
  const filteredMenus = filterMenus(data.menus, query, availability);
  const visibleMenuIds = new Set(filteredMenus.map((menu) => menu.id));
  const hasMenuFilters = query.trim().length > 0 || availability !== "all";
  const tabs: Array<{ id: AdminView; label: string }> = [
    { id: "menus", label: `เมนู (${data.menus.length})` },
    { id: "groups", label: `กลุ่มตัวเลือก (${data.optionGroups.length})` },
  ];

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

  function toggleMenu(menuId: string): void {
    setExpandedMenuIds((current) => toggleId(current, menuId));
  }

  function toggleGroup(groupId: string): void {
    setExpandedGroupIds((current) => toggleId(current, groupId));
  }

  function handleTabKeyDown(
    event: KeyboardEvent<HTMLButtonElement>,
    index: number,
  ): void {
    let nextIndex: number | null = null;

    if (event.key === "ArrowRight") {
      nextIndex = (index + 1) % VIEW_ORDER.length;
    } else if (event.key === "ArrowLeft") {
      nextIndex = (index - 1 + VIEW_ORDER.length) % VIEW_ORDER.length;
    } else if (event.key === "Home") {
      nextIndex = 0;
    } else if (event.key === "End") {
      nextIndex = VIEW_ORDER.length - 1;
    }

    if (nextIndex === null) return;

    event.preventDefault();
    setView(VIEW_ORDER[nextIndex]);
    tabRefs.current[nextIndex]?.focus();
  }

  function goToGroups(): void {
    tabRefs.current[VIEW_ORDER.indexOf("groups")]?.focus();
    setView("groups");
  }

  function clearMenuFilters(): void {
    setQuery("");
    setAvailability("all");
  }

  return (
    <div className="flex flex-col gap-6">
      {error ? (
        <p role="alert" className={noticeDanger}>
          {error}
        </p>
      ) : null}

      <div
        role="tablist"
        aria-label="ส่วนจัดการเมนู"
        className="grid grid-cols-2 gap-1 rounded-xl border border-line bg-surface-muted p-1 sm:inline-flex sm:self-start"
      >
        {tabs.map((tab, index) => {
          const selected = view === tab.id;

          return (
            <button
              key={tab.id}
              ref={(node) => {
                tabRefs.current[index] = node;
              }}
              suppressHydrationWarning
              type="button"
              role="tab"
              id={`menu-admin-tab-${tab.id}`}
              aria-selected={selected}
              aria-controls={`menu-admin-panel-${tab.id}`}
              tabIndex={selected ? 0 : -1}
              onClick={() => setView(tab.id)}
              onKeyDown={(event) => handleTabKeyDown(event, index)}
              className={`inline-flex min-h-12 items-center justify-center whitespace-nowrap rounded-lg px-4 text-base font-semibold transition-colors ${
                selected
                  ? "bg-surface text-ink"
                  : "text-ink-muted hover:bg-surface/70 hover:text-ink"
              }`}
            >
              {tab.label}
            </button>
          );
        })}
      </div>

      <div
        id="menu-admin-panel-menus"
        role="tabpanel"
        aria-labelledby="menu-admin-tab-menus"
        className={view === "menus" ? "flex flex-col gap-5" : "hidden"}
      >
        <h2 className="sr-only">รายการเมนู</h2>

        <div className="flex flex-col gap-3">
          <label className="flex flex-col gap-1.5 sm:max-w-xl">
            <span className={fieldLabel}>ค้นหาเมนู</span>
            <input
              suppressHydrationWarning
              type="search"
              value={query}
              onChange={(event) => setQuery(event.currentTarget.value)}
              placeholder="พิมพ์ชื่อเมนูหรือคำเรียก"
              className={input}
            />
          </label>

          <div
            role="group"
            aria-label="กรองตามสถานะ"
            className="flex flex-wrap gap-2"
          >
            {STATUS_FILTERS.map((filter) => {
              const selected = availability === filter.value;

              return (
                <button
                  key={filter.value}
                  suppressHydrationWarning
                  type="button"
                  aria-pressed={selected}
                  onClick={() => setAvailability(filter.value)}
                  className={`inline-flex min-h-12 items-center justify-center rounded-xl border px-4 text-base font-medium transition-colors ${
                    selected
                      ? "border-brand bg-brand-soft text-brand-ink"
                      : "border-line bg-surface text-ink hover:bg-surface-muted"
                  }`}
                >
                  {filter.label} ({statusCounts[filter.value]})
                </button>
              );
            })}
          </div>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-3">
          <p className={meta} role="status" aria-live="polite">
            {hasMenuFilters
              ? `พบ ${filteredMenus.length} จาก ${data.menus.length} เมนู`
              : `ทั้งหมด ${data.menus.length} เมนู`}
          </p>
          <button
            suppressHydrationWarning
            type="button"
            aria-expanded={showAddMenu}
            aria-controls="add-menu-form"
            onClick={() => setShowAddMenu((open) => !open)}
            className={buttonSecondary}
          >
            {showAddMenu ? "ซ่อนฟอร์มเพิ่มเมนู" : "เพิ่มเมนูใหม่"}
          </button>
        </div>

        <div id="add-menu-form" className={showAddMenu ? "block" : "hidden"}>
          <AddMenuForm request={request} busy={busy} />
        </div>

        {data.optionGroups.length === 0 ? (
          <div className="flex flex-wrap items-center gap-x-1 gap-y-1">
            <p className={metaSoft}>ยังไม่มีกลุ่มตัวเลือกในระบบ</p>
            <button
              suppressHydrationWarning
              type="button"
              onClick={goToGroups}
              className="inline-flex min-h-12 items-center rounded px-1 font-semibold text-brand-ink underline underline-offset-4 hover:text-brand-strong"
            >
              ไปที่กลุ่มตัวเลือก
            </button>
          </div>
        ) : null}

        {data.menus.length === 0 ? (
          <p className={emptyState}>ยังไม่มีเมนู</p>
        ) : (
          <>
            {filteredMenus.length === 0 ? (
              <div className={`${emptyState} flex flex-col items-center gap-3`}>
                <p>ไม่พบเมนูที่ตรงกับคำค้นหรือตัวกรอง</p>
                <button
                  suppressHydrationWarning
                  type="button"
                  onClick={clearMenuFilters}
                  className={buttonSecondary}
                >
                  ล้างคำค้นและตัวกรอง
                </button>
              </div>
            ) : null}
            <ul
              className={
                filteredMenus.length === 0
                  ? "hidden"
                  : "flex flex-col gap-3"
              }
            >
              {data.menus.map((menu) => (
                <MenuCard
                  key={menu.id}
                  menu={menu}
                  groups={data.optionGroups}
                  request={request}
                  busy={busy}
                  visible={visibleMenuIds.has(menu.id)}
                  expanded={expandedMenuIds.has(menu.id)}
                  onToggle={() => toggleMenu(menu.id)}
                />
              ))}
            </ul>
          </>
        )}
      </div>

      <div
        id="menu-admin-panel-groups"
        role="tabpanel"
        aria-labelledby="menu-admin-tab-groups"
        className={view === "groups" ? "flex flex-col gap-5" : "hidden"}
      >
        <h2 className="sr-only">กลุ่มตัวเลือก</h2>

        <div className="flex flex-wrap items-center justify-between gap-3">
          <p className={meta}>ทั้งหมด {data.optionGroups.length} กลุ่ม</p>
          <button
            suppressHydrationWarning
            type="button"
            aria-expanded={showAddGroup}
            aria-controls="add-group-form"
            onClick={() => setShowAddGroup((open) => !open)}
            className={buttonSecondary}
          >
            {showAddGroup ? "ซ่อนฟอร์มเพิ่มกลุ่ม" : "เพิ่มกลุ่มตัวเลือก"}
          </button>
        </div>

        <div id="add-group-form" className={showAddGroup ? "block" : "hidden"}>
          <AddGroupForm request={request} busy={busy} />
        </div>

        {data.optionGroups.length === 0 ? (
          <p className={emptyState}>ยังไม่มีกลุ่มตัวเลือก</p>
        ) : (
          <ul className="flex flex-col gap-3">
            {data.optionGroups.map((group) => (
              <GroupCard
                key={group.id}
                group={group}
                request={request}
                busy={busy}
                expanded={expandedGroupIds.has(group.id)}
                onToggle={() => toggleGroup(group.id)}
              />
            ))}
          </ul>
        )}
      </div>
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
    <form onSubmit={submit} className={`${card} flex flex-col gap-4`}>
      <p className="text-base font-semibold text-ink">เพิ่มเมนูใหม่</p>
      <div className="grid gap-4 sm:grid-cols-[minmax(0,2fr)_minmax(0,1fr)_auto] sm:items-end">
        <label className="flex flex-col gap-1.5">
          <span className={fieldLabel}>ชื่อเมนู</span>
          <input
            suppressHydrationWarning
            name="name"
            required
            maxLength={80}
            className={input}
          />
        </label>
        <label className="flex flex-col gap-1.5">
          <span className={fieldLabel}>ราคา (บาท)</span>
          <input
            suppressHydrationWarning
            name="price"
            inputMode="decimal"
            placeholder="0"
            className={input}
          />
        </label>
        <button
          suppressHydrationWarning
          type="submit"
          disabled={busy}
          className={buttonPrimary}
        >
          เพิ่มเมนู
        </button>
      </div>
      <p className={metaSoft}>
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
  visible,
  expanded,
  onToggle,
}: Shared & {
  menu: AdminMenu;
  groups: AdminOptionGroup[];
  visible: boolean;
  expanded: boolean;
  onToggle: () => void;
}) {
  const detailId = `menu-detail-${menu.id}`;
  // ติ๊กแล้วเห็นผลทันทีระหว่างรอ API + router.refresh(); ถ้า API ไม่ผ่านจะย้อนกลับ
  const [linkedGroupIds, setLinkedGroupIds] = useState<ReadonlySet<string>>(
    () => new Set(menu.optionGroupIds),
  );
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

  async function setGroupLink(groupId: string, shouldLink: boolean) {
    const previous = linkedGroupIds;
    setLinkedGroupIds((current) => {
      const next = new Set(current);
      if (shouldLink) next.add(groupId);
      else next.delete(groupId);
      return next;
    });

    const ok = shouldLink
      ? await request("POST", `/api/menus/${menu.id}/option-groups`, {
          optionGroupId: groupId,
        })
      : await request(
          "DELETE",
          `/api/menus/${menu.id}/option-groups/${groupId}`,
        );

    if (!ok) setLinkedGroupIds(previous);
  }

  return (
    <li
      className={
        visible ? "rounded-xl border border-line bg-surface" : "hidden"
      }
    >
      <h3 className="text-base font-semibold text-ink">
        <button
          suppressHydrationWarning
          type="button"
          aria-expanded={expanded}
          aria-controls={detailId}
          onClick={onToggle}
          className="flex min-h-14 w-full items-start justify-between gap-3 rounded-xl px-4 py-3 text-left transition-colors hover:bg-surface-muted sm:px-5"
        >
          <span className="flex min-w-0 flex-col gap-1">
            <span className="flex flex-wrap items-center gap-2">
              <span className="break-words text-base font-semibold text-ink">
                {menu.name}
              </span>
              <span
                className={
                  menu.isAvailable ? badgeSuccess : badgeNeutral
                }
              >
                {menu.isAvailable ? "เปิดขาย" : "หยุดขาย"}
              </span>
            </span>
            <span className={`${meta} font-normal`}>
              {formatMoney(menu.basePrice)} · {menu.terms.length} คำเรียก ·{" "}
              {menu.optionGroupIds.length} กลุ่มตัวเลือก
            </span>
          </span>
          <ChevronIcon expanded={expanded} />
        </button>
      </h3>

      <div
        id={detailId}
        className={
          expanded
            ? "flex flex-col gap-5 border-t border-line p-4 sm:p-5"
            : "hidden"
        }
      >
        <form
          key={`${menu.id}-${menu.name}-${menu.basePrice}-${menu.isAvailable}`}
          onSubmit={save}
          className="grid gap-4 sm:grid-cols-[minmax(0,2fr)_minmax(0,1fr)_auto_auto] sm:items-end"
        >
          <label className="flex flex-col gap-1.5">
            <span className={fieldLabel}>ชื่อเมนู</span>
            <input
              suppressHydrationWarning
              name="name"
              defaultValue={menu.name}
              required
              maxLength={80}
              className={input}
            />
          </label>
          <label className="flex flex-col gap-1.5">
            <span className={fieldLabel}>ราคา (บาท)</span>
            <input
              suppressHydrationWarning
              name="price"
              defaultValue={formatSatangInput(menu.basePrice)}
              inputMode="decimal"
              className={input}
            />
          </label>
          <label className="flex min-h-12 items-center gap-2.5 text-base text-ink">
            <input
              suppressHydrationWarning
              type="checkbox"
              name="isAvailable"
              defaultChecked={menu.isAvailable}
              className={checkbox}
            />
            <span>เปิดขาย</span>
          </label>
          <button
            suppressHydrationWarning
            type="submit"
            disabled={busy}
            className={buttonSecondaryCompact}
          >
            บันทึก
          </button>
        </form>

        <div className="flex flex-col gap-2 border-t border-line pt-4">
          <p className="text-sm font-medium text-ink">คำเรียกของเมนูนี้</p>
          <ul className="flex flex-wrap gap-2">
            {menu.terms.map((term) => (
              <li key={term.id} className={chipClass}>
                <span className="break-words py-1">{term.term}</span>
                <button
                  suppressHydrationWarning
                  type="button"
                  onClick={() => removeTerm(term)}
                  disabled={busy}
                  aria-label={`ลบคำเรียก ${term.term}`}
                  className={chipRemoveClass}
                >
                  <XIcon />
                </button>
              </li>
            ))}
          </ul>
          <form
            onSubmit={addTerm}
            className="flex flex-col gap-2 sm:flex-row sm:items-center"
          >
            <input
              suppressHydrationWarning
              name="term"
              required
              maxLength={80}
              placeholder="เพิ่มคำเรียก"
              className={`${input} sm:max-w-60`}
            />
            <button
              suppressHydrationWarning
              type="submit"
              disabled={busy}
              className={`${buttonSecondaryCompact} w-full sm:w-auto`}
            >
              เพิ่มคำ
            </button>
          </form>
        </div>

        <div className="flex flex-col gap-2 border-t border-line pt-4">
          <p className="text-sm font-medium text-ink">
            กลุ่มตัวเลือกที่ใช้กับเมนูนี้
          </p>
          {groups.length === 0 ? (
            <p className={meta}>ยังไม่มีกลุ่มตัวเลือก</p>
          ) : (
            <ul className="grid gap-x-5 gap-y-3 sm:grid-cols-2">
              {groups.map((group) => {
                const linked = linkedGroupIds.has(group.id);
                return (
                  <li key={group.id}>
                    <label className="flex min-h-12 items-start gap-2.5 text-base text-ink">
                      <input
                        suppressHydrationWarning
                        type="checkbox"
                        checked={linked}
                        disabled={busy}
                        onChange={(event) =>
                          setGroupLink(group.id, event.currentTarget.checked)
                        }
                        className={`${checkbox} mt-0.5 shrink-0`}
                      />
                      <span className="flex min-w-0 flex-col gap-0.5">
                        <span className="break-words">{group.name}</span>
                        <span className="text-sm text-ink-muted">
                          {describeGroupSelection(group)}
                        </span>
                      </span>
                    </label>
                  </li>
                );
              })}
            </ul>
          )}
        </div>

        <div className="border-t border-line pt-4 sm:flex sm:justify-end">
          <button
            suppressHydrationWarning
            type="button"
            onClick={remove}
            disabled={busy}
            className={`${buttonDangerCompact} w-full sm:w-auto`}
          >
            ลบเมนู
          </button>
        </div>
      </div>
    </li>
  );
}

function ChevronIcon({ expanded }: { expanded: boolean }) {
  return (
    <svg
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={2}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      className={`mt-0.5 h-5 w-5 shrink-0 text-ink-muted transition-transform ${
        expanded ? "rotate-180" : ""
      }`}
    >
      <path d="M6 9l6 6 6-6" />
    </svg>
  );
}

function XIcon() {
  return (
    <svg
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={2}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      className="h-4 w-4"
    >
      <path d="M6 6l12 12M18 6L6 18" />
    </svg>
  );
}

function describeGroupRange(group: AdminOptionGroup): string {
  if (group.minSelect === group.maxSelect) return `เลือก ${group.maxSelect}`;
  if (group.minSelect === 0) return `เลือกได้สูงสุด ${group.maxSelect}`;
  return `เลือก ${group.minSelect}–${group.maxSelect}`;
}

function describeGroupSelection(group: AdminOptionGroup): string {
  const required = group.isRequired ? "บังคับเลือก · " : "";

  return `${group.values.length} ค่า · ${required}${describeGroupRange(group)}`;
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
    <form onSubmit={submit} className={`${card} flex flex-col gap-4`}>
      <p className="text-base font-semibold text-ink">เพิ่มกลุ่มตัวเลือก</p>
      <div className="grid gap-4 sm:grid-cols-2 sm:items-end lg:grid-cols-[minmax(0,2fr)_minmax(0,1fr)_minmax(0,1fr)_auto_auto]">
        <label className="flex flex-col gap-1.5 sm:col-span-2 lg:col-span-1">
          <span className={fieldLabel}>ชื่อกลุ่ม</span>
          <input
            suppressHydrationWarning
            name="name"
            required
            maxLength={80}
            className={input}
          />
        </label>
        <label className="flex flex-col gap-1.5">
          <span className={fieldLabel}>เลือกต่ำสุด</span>
          <input
            suppressHydrationWarning
            name="minSelect"
            type="number"
            min={0}
            max={20}
            defaultValue={0}
            className={input}
          />
        </label>
        <label className="flex flex-col gap-1.5">
          <span className={fieldLabel}>เลือกสูงสุด</span>
          <input
            suppressHydrationWarning
            name="maxSelect"
            type="number"
            min={1}
            max={20}
            defaultValue={1}
            className={input}
          />
        </label>
        <label className="flex min-h-12 items-center gap-2.5 text-base text-ink">
          <input
            suppressHydrationWarning
            type="checkbox"
            name="isRequired"
            className={checkbox}
          />
          <span>บังคับเลือก</span>
        </label>
        <button
          suppressHydrationWarning
          type="submit"
          disabled={busy}
          className={`${buttonPrimary} w-full sm:w-auto sm:justify-self-end lg:justify-self-auto`}
        >
          เพิ่มกลุ่ม
        </button>
      </div>
      <p className={metaSoft}>
        กลุ่มที่บังคับเลือกต้องมีจำนวนขั้นต่ำอย่างน้อย 1
        และจำนวนสูงสุดต้องไม่น้อยกว่าขั้นต่ำ
      </p>
    </form>
  );
}

function GroupCard({
  group,
  request,
  busy,
  expanded,
  onToggle,
}: Shared & {
  group: AdminOptionGroup;
  expanded: boolean;
  onToggle: () => void;
}) {
  const detailId = `group-detail-${group.id}`;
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
    <li className="rounded-xl border border-line bg-surface">
      <h3 className="text-base font-semibold text-ink">
        <button
          suppressHydrationWarning
          type="button"
          aria-expanded={expanded}
          aria-controls={detailId}
          onClick={onToggle}
          className="flex min-h-14 w-full items-start justify-between gap-3 rounded-xl px-4 py-3 text-left transition-colors hover:bg-surface-muted sm:px-5"
        >
          <span className="flex min-w-0 flex-col gap-1">
            <span className="flex flex-wrap items-center gap-2">
              <span className="break-words text-base font-semibold text-ink">
                {group.name}
              </span>
              <span
                className={group.isRequired ? badgeBrand : badgeNeutral}
              >
                {group.isRequired ? "บังคับเลือก" : "ไม่บังคับเลือก"}
              </span>
            </span>
            <span className={`${meta} font-normal`}>
              {group.values.length} ค่า · {describeGroupRange(group)}
            </span>
          </span>
          <ChevronIcon expanded={expanded} />
        </button>
      </h3>

      <div
        id={detailId}
        className={
          expanded
            ? "flex flex-col gap-5 border-t border-line p-4 sm:p-5"
            : "hidden"
        }
      >
        <form
          key={`${group.id}-${group.name}-${group.isRequired}-${group.minSelect}-${group.maxSelect}`}
          onSubmit={save}
          className="grid gap-4 sm:grid-cols-2 sm:items-end lg:grid-cols-[minmax(0,2fr)_minmax(0,1fr)_minmax(0,1fr)_auto_auto]"
        >
          <label className="flex flex-col gap-1.5 sm:col-span-2 lg:col-span-1">
            <span className={fieldLabel}>ชื่อกลุ่ม</span>
            <input
              suppressHydrationWarning
              name="name"
              defaultValue={group.name}
              required
              maxLength={80}
              className={input}
            />
          </label>
          <label className="flex flex-col gap-1.5">
            <span className={fieldLabel}>เลือกต่ำสุด</span>
            <input
              suppressHydrationWarning
              name="minSelect"
              type="number"
              min={0}
              max={20}
              defaultValue={group.minSelect}
              className={input}
            />
          </label>
          <label className="flex flex-col gap-1.5">
            <span className={fieldLabel}>เลือกสูงสุด</span>
            <input
              suppressHydrationWarning
              name="maxSelect"
              type="number"
              min={1}
              max={20}
              defaultValue={group.maxSelect}
              className={input}
            />
          </label>
          <label className="flex min-h-12 items-center gap-2.5 text-base text-ink">
            <input
              suppressHydrationWarning
              type="checkbox"
              name="isRequired"
              defaultChecked={group.isRequired}
              className={checkbox}
            />
            <span>บังคับเลือก</span>
          </label>
          <button
            suppressHydrationWarning
            type="submit"
            disabled={busy}
            className={`${buttonSecondaryCompact} w-full sm:w-auto sm:justify-self-end lg:justify-self-auto`}
          >
            บันทึก
          </button>
        </form>

        <div className="flex flex-col gap-4 border-t border-line pt-4">
          <p className="text-sm font-medium text-ink">
            ค่าตัวเลือก ({group.values.length})
          </p>

          {group.values.length === 0 ? (
            <p className={meta}>ยังไม่มีค่าตัวเลือก</p>
          ) : (
            <ul className="flex flex-col">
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
            className="grid gap-4 border-t border-line pt-4 sm:grid-cols-[minmax(0,2fr)_minmax(0,1fr)_auto] sm:items-end"
          >
            <label className="flex flex-col gap-1.5">
              <span className="text-sm font-medium text-ink">
                เพิ่มค่าตัวเลือก
              </span>
              <input
                suppressHydrationWarning
                name="name"
                required
                maxLength={80}
                className={input}
              />
            </label>
            <label className="flex flex-col gap-1.5">
              <span className="text-sm font-medium text-ink">
                ราคาบวก (บาท)
              </span>
              <input
                suppressHydrationWarning
                name="price"
                inputMode="decimal"
                placeholder="0"
                className={input}
              />
            </label>
            <button
              suppressHydrationWarning
              type="submit"
              disabled={busy}
              className={buttonSecondaryCompact}
            >
              เพิ่มค่า
            </button>
          </form>
        </div>

        <div className="border-t border-line pt-4 sm:flex sm:justify-end">
          <button
            suppressHydrationWarning
            type="button"
            onClick={remove}
            disabled={busy}
            className={`${buttonDangerCompact} w-full sm:w-auto`}
          >
            ลบกลุ่ม
          </button>
        </div>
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
    <li className="border-t border-line py-4 first:border-t-0 first:pt-0 last:pb-0">
      <div className="flex flex-col gap-3">
        <form
          key={`${value.id}-${value.name}-${value.additionalPrice}-${value.isActive}`}
          onSubmit={save}
          className="grid gap-3 sm:grid-cols-2 sm:items-end lg:grid-cols-[minmax(0,2fr)_minmax(0,1fr)_auto_auto]"
        >
          <label className="flex flex-col gap-1.5">
            <span className="text-sm font-medium text-ink">ชื่อค่า</span>
            <input
              suppressHydrationWarning
              name="name"
              defaultValue={value.name}
              required
              maxLength={80}
              className={input}
            />
          </label>
          <label className="flex flex-col gap-1.5">
            <span className="text-sm font-medium text-ink">
              ราคาบวก (บาท)
            </span>
            <input
              suppressHydrationWarning
              name="price"
              defaultValue={formatSatangInput(value.additionalPrice)}
              inputMode="decimal"
              className={input}
            />
          </label>
          <label className="flex min-h-12 items-center gap-2.5 text-base text-ink">
            <input
              suppressHydrationWarning
              type="checkbox"
              name="isActive"
              defaultChecked={value.isActive}
              className={checkbox}
            />
            <span>ใช้งาน</span>
          </label>
          <div className="flex gap-2 sm:justify-end">
            <button
              suppressHydrationWarning
              type="submit"
              disabled={busy}
              className={`${buttonSecondaryCompact} flex-1 sm:flex-none`}
            >
              บันทึก
            </button>
            <button
              suppressHydrationWarning
              type="button"
              onClick={remove}
              disabled={busy}
              className={`${buttonDangerCompact} flex-1 sm:flex-none`}
            >
              ลบ
            </button>
          </div>
        </form>

        <div className="flex flex-wrap items-center gap-2">
          <span className={meta}>คำเรียก:</span>
          {value.terms.length === 0 ? (
            <span className="text-sm text-ink-soft">ยังไม่มี</span>
          ) : (
            <ul className="flex flex-wrap gap-2">
              {value.terms.map((term) => (
                <li key={term.id} className={chipClass}>
                  <span className="break-words py-1">{term.term}</span>
                  <button
                    suppressHydrationWarning
                    type="button"
                    onClick={() =>
                      request("DELETE", `/api/priced-terms/${term.id}`)
                    }
                    disabled={busy}
                    aria-label={`ลบคำเรียก ${term.term}`}
                    className={chipRemoveClass}
                  >
                    <XIcon />
                  </button>
                </li>
              ))}
            </ul>
          )}
          <form
            onSubmit={addTerm}
            className="flex w-full flex-col gap-2 sm:w-auto sm:flex-row sm:items-center"
          >
            <input
              suppressHydrationWarning
              name="term"
              required
              maxLength={80}
              placeholder="เพิ่มคำเรียก"
              className={`${input} sm:max-w-52`}
            />
            <button
              suppressHydrationWarning
              type="submit"
              disabled={busy}
              className={`${buttonSecondaryCompact} w-full sm:w-auto`}
            >
              เพิ่ม
            </button>
          </form>
        </div>
      </div>
    </li>
  );
}
