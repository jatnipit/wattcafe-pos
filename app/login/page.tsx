import { Suspense } from "react";

import { card, h1, lede, meta, pageShellNarrow } from "@/src/ui/styles";

import { LoginActions } from "./login-actions";

export const metadata = {
  title: "เข้าสู่ระบบ · Watt Cafe POS",
};

export default function LoginPage() {
  return (
    <main className={pageShellNarrow}>
      <section className={`${card} flex flex-col gap-5`}>
        <header className="flex flex-col gap-2">
          <h1 className={h1}>เข้าสู่ระบบ</h1>
          <p className={lede}>
            ระบบนี้สำหรับคนของร้านเท่านั้น ใช้บัญชี Google
            ที่ผู้ดูแลเพิ่มไว้ให้
          </p>
        </header>

        <Suspense fallback={null}>
          <LoginActions />
        </Suspense>

        <p className={meta}>
          ถ้าล็อกอินแล้วขึ้นว่าไม่ได้รับอนุญาต
          แปลว่าอีเมลนี้ยังไม่มีบัญชีในระบบ ให้ติดต่อเจ้าของร้าน
        </p>
      </section>
    </main>
  );
}
