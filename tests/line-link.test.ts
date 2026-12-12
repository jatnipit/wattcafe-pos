import { createHmac } from "node:crypto";
import { describe, expect, it } from "vitest";

import {
  generateLinkCode,
  hashLinkCode,
  linkReplyText,
  parseLinkCommand,
  type LinkRedeemOutcome,
} from "@/src/line/link";

describe("parseLinkCommand", () => {
  it("อ่านรหัส 6 หลักหลังคำว่า ผูก", () => {
    expect(parseLinkCommand("ผูก 123456")).toBe("123456");
    expect(parseLinkCommand("  ผูก 000001  ")).toBe("000001");
    expect(parseLinkCommand("ผูก    654321")).toBe("654321");
  });

  it("ไม่ตีความข้อความอื่นเป็นคำสั่งผูก", () => {
    expect(parseLinkCommand("โกโก้ปั่น 2 แก้ว")).toBeNull();
    expect(parseLinkCommand("ผูก")).toBeNull();
    expect(parseLinkCommand("ผูก 12345")).toBeNull();
    expect(parseLinkCommand("ผูก 1234567")).toBeNull();
    expect(parseLinkCommand("ผูก abcdef")).toBeNull();
    expect(parseLinkCommand("ผูก123456")).toBeNull();
    expect(parseLinkCommand("ช่วยผูก 123456")).toBeNull();
    expect(parseLinkCommand("ผูก 123456 ขอบคุณ")).toBeNull();
  });
});

describe("generateLinkCode", () => {
  it("สร้างรหัส 6 หลักเสมอ", () => {
    const codes = Array.from({ length: 200 }, () => generateLinkCode());

    for (const code of codes) {
      expect(code).toMatch(/^\d{6}$/);
    }

    // ถ้าสุ่มได้ค่าเดียวซ้ำทั้ง 200 ครั้ง แปลว่าสุ่มผิดแน่นอน
    expect(new Set(codes).size).toBeGreaterThan(1);
  });
});

describe("hashLinkCode", () => {
  const pepper = "test-pepper";

  it("ตรงกับ HMAC-SHA256 พร้อม domain และ pepper เดียวกัน", async () => {
    const expected = createHmac("sha256", pepper)
      .update("watt-cafe-line-link:v1:123456", "utf8")
      .digest("hex");

    expect(await hashLinkCode(pepper, "123456")).toBe(expected);
  });

  it("ให้ผลเดิมทุกครั้งและเปลี่ยนเมื่อ pepper หรือรหัสเปลี่ยน", async () => {
    const first = await hashLinkCode(pepper, "123456");

    expect(await hashLinkCode(pepper, "123456")).toBe(first);
    expect(await hashLinkCode("other-pepper", "123456")).not.toBe(first);
    expect(await hashLinkCode(pepper, "654321")).not.toBe(first);
    expect(first).toMatch(/^[0-9a-f]{64}$/);
  });
});

describe("linkReplyText", () => {
  it("ยืนยันพร้อมชื่อบัญชีเมื่อผูกสำเร็จ", () => {
    expect(
      linkReplyText({ outcome: "ok", displayName: "พนักงานทดสอบ" }),
    ).toContain("พนักงานทดสอบ");
  });

  it("มีข้อความสั้น ๆ ครบทุกผลลัพธ์", () => {
    const outcomes: LinkRedeemOutcome[] = [
      "code_not_found",
      "code_expired",
      "code_used",
      "already_linked",
      "user_already_linked",
      "user_inactive",
      "rate_limited",
    ];

    for (const outcome of outcomes) {
      const text = linkReplyText({ outcome, displayName: null });
      expect(text.length).toBeGreaterThan(0);
      expect(text.length).toBeLessThanOrEqual(200);
    }
  });

  it("ไม่สร้างข้อความสำหรับ event ซ้ำ", () => {
    expect(linkReplyText({ outcome: "duplicate", displayName: null })).toBe("");
  });
});
