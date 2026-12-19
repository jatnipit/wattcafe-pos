export type MenuAvailabilityFilter = "all" | "available" | "unavailable";

export type FilterableMenu = {
  name: string;
  isAvailable: boolean;
  terms: ReadonlyArray<{ term: string }>;
};

/**
 * กรองเมนูตามชื่อ สถานะเปิดขาย และคำเรียกของเมนู
 *
 * คำค้นหลายคำต้องตรงครบทุกคำ (ไม่สนตัวพิมพ์เล็ก/ใหญ่) เพื่อให้ค้น
 * "ชา ไทย" หรือ "ชาไทย" ได้ทั้งคู่
 */
export function filterMenus<T extends FilterableMenu>(
  menus: readonly T[],
  query: string,
  availability: MenuAvailabilityFilter,
): T[] {
  const tokens = query
    .trim()
    .toLocaleLowerCase("th")
    .split(/\s+/)
    .filter((token) => token.length > 0);

  return menus.filter((menu) => {
    if (availability === "available" && !menu.isAvailable) return false;
    if (availability === "unavailable" && menu.isAvailable) return false;
    if (tokens.length === 0) return true;

    const haystack = [menu.name, ...menu.terms.map((term) => term.term)]
      .join(" ")
      .toLocaleLowerCase("th");

    return tokens.every((token) => haystack.includes(token));
  });
}

export function countMenusByAvailability(
  menus: readonly Pick<FilterableMenu, "isAvailable">[],
): Record<MenuAvailabilityFilter, number> {
  let available = 0;
  let unavailable = 0;

  for (const menu of menus) {
    if (menu.isAvailable) available += 1;
    else unavailable += 1;
  }

  return { all: menus.length, available, unavailable };
}
