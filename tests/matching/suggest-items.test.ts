import { describe, expect, it } from "vitest";

import { normalizeText } from "@/src/matching/normalize";
import { suggestItems } from "@/src/matching/suggest-items";
import { testDictionary } from "../support/matching-dictionary";
import { matcherCorpus } from "../support/matcher-corpus";

function summarize(
  items: ReturnType<typeof suggestItems>["items"],
): Array<{ name: string; quantity: number; unitPrice: number }> {
  return items.map(({ name, quantity, unitPrice }) => ({
    name,
    quantity,
    unitPrice,
  }));
}

describe("normalizeText", () => {
  it("แปลงเลขไทยเป็นเลขอารบิก", () => {
    expect(normalizeText("โกโก้ ๒ แก้ว")).toBe("โกโก้2แก้ว");
  });

  it("ตัดช่องว่างและคำลงท้าย", () => {
    expect(normalizeText("  โกโก้ปั่น  2 แก้วครับ  ")).toBe("โกโก้ปั่น2แก้ว");
    expect(normalizeText("ขอบคุณนะคะ")).toBe("ขอบคุณ");
  });

  it("เป็น idempotent", () => {
    const once = normalizeText("ชาไทยเย็น หวานน้อย นะคะ");
    expect(normalizeText(once)).toBe(once);
  });
});

describe("suggestItems corpus", () => {
  it("มีประโยคทดสอบอย่างน้อย 100 ประโยค", () => {
    expect(matcherCorpus.length).toBeGreaterThanOrEqual(100);
  });

  for (const entry of matcherCorpus) {
    it(`${entry.text}${entry.note ? ` (${entry.note})` : ""}`, () => {
      const result = suggestItems(testDictionary, entry.text);
      expect(summarize(result.items)).toEqual(entry.expected);
    });
  }
});

describe("suggestItems ตาม acceptance ของ ticket 04", () => {
  it("โกโก้ปั่น 2 แก้ว เป็นรายการเดียว ราคา 80 บาท", () => {
    const result = suggestItems(testDictionary, "โกโก้ปั่น 2 แก้ว");

    expect(result.items).toHaveLength(1);
    expect(result.items[0]).toMatchObject({
      name: "โกโก้ปั่น",
      quantity: 2,
      unitPrice: 4000,
    });
    expect(result.items[0].unitPrice * result.items[0].quantity).toBe(8000);
  });

  it("โกโก้ปั่น ไม่ถูกนับเป็นโกโก้และปั่นสองรอบ", () => {
    const result = suggestItems(testDictionary, "โกโก้ปั่น");

    expect(result.items).toHaveLength(1);
    expect(result.items[0].options).toHaveLength(1);
    expect(result.items[0].options[0].name).toBe("ปั่น");
  });

  it("ข้อความที่ไม่มีเมนูคืนรายการว่างและบอกส่วนที่จับไม่ได้", () => {
    const result = suggestItems(testDictionary, "สวัสดีครับ");

    expect(result.items).toEqual([]);
    expect(result.unmatched).toBe("สวัสดี");
  });

  it("เมนูที่ปิดขายไม่ถูกจับ", () => {
    const dictionary = {
      ...testDictionary,
      menus: testDictionary.menus.map((menu) =>
        menu.name === "โกโก้" ? { ...menu, isAvailable: false } : menu,
      ),
    };

    const result = suggestItems(dictionary, "โกโก้ปั่น 2 แก้ว");

    expect(result.items).toEqual([]);
    expect(result.unmatched).toContain("โกโก้");
  });

  it("ค่าตัวเลือกที่ปิดใช้งานไม่ถูกจับ แต่เมนูยังถูกจับ", () => {
    const dictionary = {
      ...testDictionary,
      optionValues: testDictionary.optionValues.map((option) =>
        option.name === "ปั่น" ? { ...option, isActive: false } : option,
      ),
    };

    const result = suggestItems(dictionary, "โกโก้ปั่น");

    expect(result.items).toHaveLength(1);
    expect(result.items[0]).toMatchObject({
      name: "โกโก้",
      quantity: 1,
      unitPrice: 3500,
    });
  });

  it("คำที่ยาวที่สุดชนะและไม่นับซ้อน", () => {
    const result = suggestItems(testDictionary, "กาแฟโบราณ");

    expect(result.items).toHaveLength(1);
    expect(result.items[0].name).toBe("กาแฟ");
  });

  it("priceOverride แทนราคาบวกของค่าตัวเลือกเฉพาะเมนูนั้น", () => {
    const dictionary = {
      ...testDictionary,
      menuOptionGroups: testDictionary.menuOptionGroups.map((link) =>
        link.menuId === "menu-mocha" && link.optionGroupId === "group-form"
          ? { ...link, priceOverride: 1500 }
          : link,
      ),
    };

    const mocha = suggestItems(dictionary, "โกโก้ปั่น");
    expect(mocha.items).toHaveLength(1);
    expect(mocha.items[0]).toMatchObject({
      name: "โกโก้ปั่น",
      unitPrice: 5000,
    });
    expect(mocha.items[0].options[0]).toMatchObject({
      name: "ปั่น",
      additionalPrice: 1500,
    });

    const thaiTea = suggestItems(dictionary, "ชาไทยปั่น");
    expect(thaiTea.items[0]).toMatchObject({
      name: "ชาไทยปั่น",
      unitPrice: 3500,
    });
  });
});
