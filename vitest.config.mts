import { fileURLToPath } from "node:url";

import { defineConfig } from "vitest/config";

export default defineConfig({
  resolve: {
    alias: {
      "@": fileURLToPath(new URL(".", import.meta.url)),
    },
  },
  test: {
    environment: "node",
    include: ["tests/**/*.test.ts"],
    setupFiles: ["tests/support/env.ts"],
    // ทุกไฟล์ใช้ฐานข้อมูล local ก้อนเดียวกันและ truncate ระหว่างเทสต์
    // จึงต้องรันทีละไฟล์ ไม่ให้ไฟล์หนึ่งล้างข้อมูลของอีกไฟล์
    fileParallelism: false,
    testTimeout: 30_000,
    hookTimeout: 30_000,
  },
});
