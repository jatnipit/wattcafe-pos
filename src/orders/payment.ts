/** สถานะและวิธีจ่ายที่ใช้ร่วมกันระหว่าง service, query และ UI */

export type PaymentStatus = "unpaid" | "paid";

export type PaymentMethod = "cash" | "transfer";

export type PaymentInfo = {
  status: PaymentStatus;
  method: PaymentMethod | null;
  paidAt: string | null;
  amountReceived: number | null;
  transferReference: string | null;
};

export type PaymentHistoryEntry = {
  id: string;
  fromStatus: PaymentStatus;
  toStatus: PaymentStatus;
  method: PaymentMethod | null;
  paidAt: string | null;
  amountReceived: number | null;
  transferReference: string | null;
  changedBy: string | null;
  changedByName: string | null;
  changedAt: string;
};

export const unpaidPayment: PaymentInfo = {
  status: "unpaid",
  method: null,
  paidAt: null,
  amountReceived: null,
  transferReference: null,
};
