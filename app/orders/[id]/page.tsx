import { notFound } from "next/navigation";
import { Suspense } from "react";
import { connection } from "next/server";

import { requireViewer } from "@/src/auth/guards";
import { createServiceClient } from "@/src/db/supabase";
import { getOrderForEdit, listMenuChoices } from "@/src/orders/queries";
import { isOrderId } from "@/src/orders/service";
import { loadingText, pageShellDetail } from "@/src/ui/styles";

import { OrderDetail } from "./order-detail";

export default function OrderPage({ params }: PageProps<"/orders/[id]">) {
  return (
    <main className={pageShellDetail}>
      <Suspense fallback={<p className={loadingText}>กำลังโหลด...</p>}>
        <OrderContent params={params} />
      </Suspense>
    </main>
  );
}

async function OrderContent({
  params,
}: Pick<PageProps<"/orders/[id]">, "params">) {
  // ต้อง defer ไปตอนมี request จริง เพราะ Supabase auth อ่านเวลาปัจจุบัน
  await connection();

  const viewer = await requireViewer();

  const { id } = await params;
  if (!isOrderId(id)) notFound();

  const client = createServiceClient();
  const order = await getOrderForEdit(client, id);

  if (!order) notFound();

  // ใบที่เริ่มส่งแล้วแก้รายการไม่ได้ จึงไม่ต้องโหลดแคตตาล็อก
  const menus =
    order.status === "received" ? await listMenuChoices(client) : [];

  return (
    <OrderDetail order={order} menus={menus} viewerRole={viewer.role} />
  );
}
