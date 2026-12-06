export const metadata = {
  title: "ไม่ได้รับอนุญาต · Watt Cafe POS",
  robots: { index: false, follow: false },
};

export default function UnauthorizedPage() {
  return (
    <main className="mx-auto flex w-full max-w-md flex-1 flex-col justify-center gap-6 px-6 py-12">
      <header className="flex flex-col gap-2">
        <h1 className="text-2xl font-semibold text-zinc-900 dark:text-zinc-50">
          ไม่ได้รับอนุญาต
        </h1>
        <p className="text-sm text-zinc-600 dark:text-zinc-400">
          บัญชี Google นี้ล็อกอินสำเร็จ แต่ยังไม่มีสิทธิ์ใช้ระบบ
          หรือบัญชีถูกระงับอยู่
        </p>
      </header>

      <p className="text-sm text-zinc-600 dark:text-zinc-400">
        ให้เจ้าของร้านเพิ่มอีเมลนี้เป็น Staff หรือเปิดบัญชีคืนก่อน
        แล้วค่อยล็อกอินใหม่
      </p>

      <div className="flex flex-col gap-3">
        <a
          href="/login"
          className="rounded-lg border border-zinc-300 px-4 py-3 text-center text-sm font-medium text-zinc-900 hover:bg-zinc-100 dark:border-zinc-700 dark:text-zinc-100 dark:hover:bg-zinc-900"
        >
          กลับไปหน้าเข้าสู่ระบบ
        </a>

        <form action="/auth/logout" method="post">
          <button
            suppressHydrationWarning
            type="submit"
            className="w-full rounded-lg px-4 py-3 text-center text-sm text-zinc-600 hover:bg-zinc-100 dark:text-zinc-400 dark:hover:bg-zinc-900"
          >
            ออกจากระบบ
          </button>
        </form>
      </div>
    </main>
  );
}
