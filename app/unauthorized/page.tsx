import { buttonPrimary, card, h1, lede, pageShellNarrow } from "@/src/ui/styles";

export const metadata = {
  title: "ไม่ได้รับอนุญาต · Watt Cafe POS",
  robots: { index: false, follow: false },
};

export default function UnauthorizedPage() {
  return (
    <main className={pageShellNarrow}>
      <section className={`${card} flex flex-col gap-5`}>
        <header className="flex flex-col gap-2">
          <h1 className={h1}>ไม่ได้รับอนุญาต</h1>
          <p className={lede}>
            บัญชี Google นี้ล็อกอินสำเร็จ แต่ยังไม่มีสิทธิ์ใช้ระบบ
            หรือบัญชีถูกระงับอยู่
          </p>
        </header>

        <p className={lede}>
          ให้เจ้าของร้านเพิ่มอีเมลนี้เป็น Staff หรือเปิดบัญชีคืนก่อน
          แล้วค่อยล็อกอินใหม่
        </p>

        <div className="flex flex-col gap-3">
          <a href="/login" className={`${buttonPrimary} w-full`}>
            กลับไปหน้าเข้าสู่ระบบ
          </a>

          <form action="/auth/logout" method="post">
            <button
              suppressHydrationWarning
              type="submit"
              className="inline-flex min-h-12 w-full items-center justify-center rounded-xl px-4 text-base text-ink-muted hover:bg-surface-muted"
            >
              ออกจากระบบ
            </button>
          </form>
        </div>
      </section>
    </main>
  );
}
