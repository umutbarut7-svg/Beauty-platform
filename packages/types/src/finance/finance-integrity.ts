import type { MvpApiClient } from "../mvp-client.js";
import { currencyCode, minor, object, resourceId } from "./financial-cash.js";

export const periods = [7, 30, 90] as const;
export type Period = (typeof periods)[number];
const range = (start: unknown, end: unknown, days: Period) => {
  if (
    typeof start !== "string" ||
    typeof end !== "string" ||
    Date.parse(end) - Date.parse(start) !== days * 86400000
  )
    throw new Error("Mutabakat dönemi doğrulanamadı.");
  return { start, end };
};

export async function readFinanceIntegrity(
  api: Pick<MvpApiClient, "request">,
  businessId: string,
  days: Period,
) {
  if (!resourceId(businessId) || !periods.includes(days))
    throw new Error("Geçerli bir mutabakat dönemi seçin.");
  const route = "/businesses/" + businessId + "/financial/";
  const query = "?days=" + days;
  const [refundResponse, staffResponse] = await Promise.all([
    api.request<unknown>(route + "refund-reconciliation" + query),
    api.request<unknown>(route + "staff-payment-integrity" + query),
  ]);
  const refunds = object(refundResponse);
  const staff = object(staffResponse);
  if (
    refunds.businessId !== businessId ||
    refunds.scope !== "REFUND_RECEIPT_LEDGER" ||
    staff.businessId !== businessId ||
    staff.evidence !== "RECORDED_PAYMENTS_ONLY" ||
    !Array.isArray(staff.currencies) ||
    staff.currencies.length > 100
  )
    throw new Error("Mutabakat işletmesi doğrulanamadı.");
  const receiptCount = minor(refunds.receiptCount);
  const refundFindings = [
    {
      label: "Makbuz ile finans defteri uyuşmuyor",
      count: minor(refunds.mismatchedReceipts),
    },
    {
      label: "Makbuza bağlı olmayan defter iadesi",
      count: minor(refunds.unlinkedRefundEntries),
    },
    {
      label: "Tahsilatı aşan toplam iade",
      count: minor(refunds.overRefundedCharges),
    },
  ];
  const refundStatus: keyof typeof statusLabels = refundFindings.some(
    (row) => BigInt(row.count) > 0n,
  )
    ? "REVIEW_REQUIRED"
    : BigInt(receiptCount) > 0n
      ? "NO_DISCREPANCIES"
      : "INSUFFICIENT_DATA";
  if (refunds.status !== refundStatus)
    throw new Error("İade mutabakatı sonucu uyuşmuyor.");
  const seen = new Set();
  const currencies = staff.currencies.map((input: unknown) => {
    const row = object(input);
    const currency = currencyCode(row.currency);
    if (seen.has(currency))
      throw new Error("Yinelenen personel mutabakatı döndü.");
    seen.add(currency);
    const earningCount = minor(row.earningCount);
    const findings = [
      {
        label: "Komisyon hesabı uyuşmuyor",
        count: minor(row.commissionMismatchCount),
      },
      {
        label: "Ödeme kaydı uyuşmuyor",
        count: minor(row.paymentMismatchCount),
      },
      {
        label: "Ödemeye bağlı olmayan kasa çıkışı",
        count: minor(row.unlinkedDrawerCount),
      },
    ];
    const status: keyof typeof statusLabels = findings.some(
      (item) => BigInt(item.count) > 0n,
    )
      ? "REVIEW_REQUIRED"
      : BigInt(earningCount) > 0n
        ? "NO_DISCREPANCIES"
        : "INSUFFICIENT_DATA";
    return { currency, earningCount, findings, status };
  });
  return {
    refunds: {
      ...range(refunds.start, refunds.endExclusive, days),
      receiptCount,
      findings: refundFindings,
      status: refundStatus,
    },
    staff: { ...range(staff.from, staff.until, days), currencies },
  };
}
export type Report = Awaited<ReturnType<typeof readFinanceIntegrity>>;
export const statusLabels = {
  REVIEW_REQUIRED: "İnceleme gerekli",
  NO_DISCREPANCIES: "Kayıtlarda fark bulunmadı",
  INSUFFICIENT_DATA: "Henüz yeterli kayıt yok",
};
