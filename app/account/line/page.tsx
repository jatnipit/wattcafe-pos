import { connection } from "next/server";
import { Suspense } from "react";
import type { ReactNode } from "react";

import { requireViewer } from "@/src/auth/guards";
import { AppNav } from "@/src/ui/app-nav";
import {
  badgeNeutral,
  badgeSuccess,
  card,
  h1,
  h2,
  lede,
  loadingText,
  meta,
  noticeInfo,
  pageShell,
} from "@/src/ui/styles";

import { LineLinkCodePanel } from "./line-link-code-panel";

const linkedFormat = new Intl.DateTimeFormat("th-TH", {
  timeZone: "Asia/Bangkok",
  day: "numeric",
  month: "short",
  year: "numeric",
  hour: "2-digit",
  minute: "2-digit",
});

export default function Page() {
  return (
    <main className={pageShell}>
      <Suspense fallback={<p className={loadingText}>กำลังโหลด...</p>}>
        <LineAccount />
      </Suspense>
    </main>
  );
}

async function LineAccount() {
  // Supabase auth client อ่านเวลาเพื่อตรวจ token จึงต้อง defer ถึงตอนมี request
  await connection();

  const viewer = await requireViewer();
  const linked = viewer.lineUserId !== null;

  return (
    <>
      <header className="flex flex-col gap-4 border-b border-line pb-5">
        <div className="flex flex-col gap-2">
          <h1 className={h1}>ผูก LINE กับบัญชี</h1>
          <p className={lede}>
            บอทรับออเดอร์เฉพาะข้อความจาก LINE ที่ผูกกับบัญชี Staff แล้วเท่านั้น
          </p>
        </div>

        <div className="flex flex-col gap-2">
          <p className={meta}>
            เข้าใช้ในชื่อ {viewer.displayName} ·{" "}
            {viewer.role === "super_admin" ? "Super Admin" : "Staff"}
          </p>
          <AppNav role={viewer.role} current="/account/line" />
        </div>
      </header>

      <section className={`${card} flex flex-col gap-3`}>
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className={h2}>สถานะการเชื่อม</h2>
          <span className={linked ? badgeSuccess : badgeNeutral}>
            {linked ? "ผูก LINE แล้ว" : "ยังไม่ผูก LINE"}
          </span>
        </div>

        {linked ? (
          <>
            <p className="text-base text-ink">
              บัญชีนี้ผูก LINE ไว้แล้วเมื่อ{" "}
              {viewer.lineLinkedAt
                ? linkedFormat.format(new Date(viewer.lineLinkedAt))
                : "ไม่ทราบเวลา"}{" "}
              น.
            </p>
            <p className={noticeInfo}>
              หนึ่งบัญชีผูก LINE ได้หนึ่งบัญชี ถ้าจะเปลี่ยนเครื่องหรือบัญชี LINE
              ให้ Super Admin ยกเลิกการเชื่อมที่หน้าจัดการบัญชีก่อน
            </p>
          </>
        ) : (
          <LineLinkCodePanel />
        )}
      </section>

      <section className="flex flex-col gap-3">
        <h2 className={h2}>วิธีผูกบัญชี</h2>
        <ol className="flex flex-col gap-3">
          <Step number={1}>
            กดสร้างรหัส 6 หลักด้านบน แล้วจดรหัสไว้
          </Step>
          <Step number={2}>
            เปิดแชต 1:1 กับ LINE Official Account ของร้านจากมือถือเครื่องที่จะใช้รับออเดอร์
          </Step>
          <Step number={3}>
            พิมพ์{" "}
            <span className="font-mono font-semibold">ผูก &lt;รหัส&gt;</span>{" "}
            แล้วส่ง เช่น{" "}
            <span className="font-mono font-semibold">ผูก 123456</span>
          </Step>
          <Step number={4}>
            รอข้อความยืนยันจากบอท แล้วส่งข้อความสั่งซื้อเข้ามาได้ตามปกติ
          </Step>
        </ol>

        <p className={meta}>
          ข้อความจาก LINE ที่ยังไม่ผูกจะถูกเพิกเฉยทั้งสองทาง: ไม่ถูกบันทึกเป็นออเดอร์
          และไม่ได้รับการตอบกลับ · รหัสใช้ได้ครั้งเดียวและหมดอายุใน 10 นาที
        </p>
      </section>
    </>
  );
}

function Step({
  number,
  children,
}: {
  number: number;
  children: ReactNode;
}) {
  return (
    <li className="flex items-start gap-3">
      <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-brand-soft text-base font-semibold text-brand-ink">
        {number}
      </span>
      <span className="text-base text-ink">{children}</span>
    </li>
  );
}
