import { NextResponse, type NextRequest } from "next/server";

import { requireApiViewer } from "@/src/auth/api";
import { createServiceClient } from "@/src/db/supabase";
import { jsonError } from "@/src/http/errors";
import {
  getDailyReport,
  InvalidReportDateError,
  isReportStatus,
  todayInBangkok,
  type ReportStatus,
} from "@/src/reports/daily";

/**
 * GET /api/reports/daily?date=YYYY-MM-DD&status=
 *
 * Staff ขึ้นไปดูรายงานยอดขายของวันได้
 *
 * - `date` ไม่ส่งมาหรือว่าง = วันนี้ตามเขตเวลา Asia/Bangkok
 * - `status` ไม่ส่งมา = ทุกสถานะ; ถ้าส่งมาต้องเป็นสถานะออเดอร์ที่รู้จัก
 *
 * ยอดขายนับเฉพาะออเดอร์ที่ชำระแล้วและไม่ถูกยกเลิก โดยยึดวันของ `paid_at`
 * รายการที่ไม่ได้อยู่ในยอดจะถูกแยกออกมาพร้อมเหตุผล
 */
export async function GET(request: NextRequest) {
  const auth = await requireApiViewer();
  if (!auth.ok) return auth.response;

  const params = new URL(request.url).searchParams;
  const date = (params.get("date") ?? "").trim() || todayInBangkok();
  const rawStatus = (params.get("status") ?? "").trim();

  let status: ReportStatus | null = null;

  if (rawStatus.length > 0) {
    if (!isReportStatus(rawStatus)) {
      return jsonError(
        422,
        "invalid_status",
        "สถานะต้องเป็น draft, received, preparing, delivering, delivered หรือ cancelled",
      );
    }

    status = rawStatus;
  }

  try {
    const report = await getDailyReport(createServiceClient(), {
      date,
      status,
    });

    return NextResponse.json({ report });
  } catch (error) {
    if (error instanceof InvalidReportDateError) {
      return jsonError(422, "invalid_date", error.message);
    }

    throw error;
  }
}
