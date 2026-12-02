import { Suspense } from "react";

import { LoginActions } from "./login-actions";

export const metadata = {
  title: "เข้าสู่ระบบ · Watt Cafe POS",
};

export default function LoginPage() {
  return (
    <main className="mx-auto flex w-full max-w-md flex-1 flex-col justify-center gap-6 px-6 py-12">
      <header className="flex flex-col gap-2">
        <h1 className="text-2xl font-semibold text-zinc-900 dark:text-zinc-50">
          เข้าสู่ระบบ
        </h1>
        <p className="text-sm text-zinc-600 dark:text-zinc-400">
          ระบบนี้สำหรับคนของร้านเท่านั้น ใช้บัญชี Google ที่ผู้ดูแลเพิ่มไว้ให้
        </p>
      </header>

      <Suspense fallback={null}>
        <LoginActions />
      </Suspense>

      <p className="text-xs text-zinc-500">
        ถ้าล็อกอินแล้วขึ้นว่าไม่ได้รับอนุญาต แปลว่าอีเมลนี้ยังไม่มีบัญชีในระบบ
        ให้ติดต่อเจ้าของร้าน
      </p>
    </main>
  );
}
