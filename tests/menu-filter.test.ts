import { describe, expect, it } from "vitest";

import {
  countMenusByAvailability,
  filterMenus,
  type FilterableMenu,
} from "@/app/admin/menus/menu-filter";

const menus: FilterableMenu[] = [
  {
    name: "ชาไทย",
    isAvailable: true,
    terms: [{ term: "ชาไทย" }, { term: "ชาเย็น" }],
  },
  {
    name: "โกโก้",
    isAvailable: true,
    terms: [{ term: "โกโก้" }, { term: "โกโก้ปั่น" }],
  },
  {
    name: "ชาเขียว",
    isAvailable: false,
    terms: [{ term: "ชาเขียว" }, { term: "เขียว" }],
  },
];

describe("filterMenus", () => {
  it("คืนทุกเมนูเมื่อคำค้นว่างและไม่กรองสถานะ", () => {
    expect(filterMenus(menus, "   ", "all")).toHaveLength(3);
  });

  it("ค้นจากชื่อเมนูและคำเรียก", () => {
    expect(filterMenus(menus, "ชา", "all").map((menu) => menu.name)).toEqual([
      "ชาไทย",
      "ชาเขียว",
    ]);
    expect(filterMenus(menus, "ปั่น", "all").map((menu) => menu.name)).toEqual([
      "โกโก้",
    ]);
  });

  it("ค้นได้ทั้งแบบมีช่องว่างและไม่สนช่องว่างหัวท้าย", () => {
    expect(
      filterMenus(menus, "  ชา ไทย  ", "all").map((menu) => menu.name),
    ).toEqual(["ชาไทย"]);
  });

  it("กรองตามสถานะเปิดขาย", () => {
    expect(
      filterMenus(menus, "", "available").map((menu) => menu.name),
    ).toEqual(["ชาไทย", "โกโก้"]);
    expect(
      filterMenus(menus, "", "unavailable").map((menu) => menu.name),
    ).toEqual(["ชาเขียว"]);
  });

  it("ใช้คำค้นร่วมกับตัวกรองสถานะ", () => {
    expect(filterMenus(menus, "ชา", "unavailable").map((menu) => menu.name)).toEqual(
      ["ชาเขียว"],
    );
  });
});

describe("countMenusByAvailability", () => {
  it("นับจำนวนเมนูแต่ละสถานะ", () => {
    expect(countMenusByAvailability(menus)).toEqual({
      all: 3,
      available: 2,
      unavailable: 1,
    });
  });
});
