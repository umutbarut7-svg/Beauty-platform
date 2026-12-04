import { useRef, useState, type ReactNode } from "react";
import { View } from "react-native";
import type { MvpApiClient } from "@beauty-platform/types";
import { AppText as Text, formatMinorUnits } from "./ui";
import { BusinessStaffEarnings } from "./BusinessStaffEarnings";

type Rate = {
  businessId: string;
  staffId: string;
  basisPoints: number;
  reason: string;
  effectiveAt: string;
};
type StaffPerformance = {
  businessId: string;
  month: string;
  timezone: string;
  canManage: boolean;
  rows: Array<{
    staffId: string;
    name: string;
    isActive: boolean;
    scheduled: number;
    completed: number;
    cancelled: number;
    noShow: number;
    currentRate: Rate | null;
    posted?: Array<{
      currency: string;
      accruedMinor: string;
      paidMinor: string;
      unpaidMinor: string;
      productMinor: string;
    }>;
    totals: Array<{
      currency: string;
      completedServiceMinor: string;
      commissionPreviewMinor: string;
      withoutRate: number;
    }>;
  }>;
};

const percent = new Intl.NumberFormat("tr-TR", { maximumFractionDigits: 2 });

export function BusinessStaffPerformance({
  api,
  businessId,
  button,
  input,
}: {
  api: MvpApiClient;
  businessId: string;
  button: (
    label: string,
    action: () => Promise<void>,
    secondary?: boolean,
  ) => ReactNode;
  input: (
    label: string,
    value: string,
    change: (value: string) => void,
  ) => ReactNode;
}) {
  const [report, setReport] = useState<StaffPerformance | null>(null);
  const [month, setMonth] = useState("");
  const [earningStaff, setEarningStaff] = useState<string | null>(null);
  const [staffId, setStaffId] = useState<string | null>(null);
  const [rate, setRate] = useState("");
  const [reason, setReason] = useState("");
  const [message, setMessage] = useState("");
  const pending = useRef(new Map<string, string>());
  const base = `/businesses/${encodeURIComponent(businessId)}/financial/staff-performance`;

  async function load() {
    const value = month.trim();
    const response = await api.request<StaffPerformance>(
      `${base}${value ? `?month=${encodeURIComponent(value)}` : ""}`,
    );
    if (
      response.businessId !== businessId ||
      (value && response.month !== value) ||
      response.rows.some(
        (row) =>
          row.currentRate &&
          (row.currentRate.staffId !== row.staffId ||
            row.currentRate.businessId !== businessId),
      )
    )
      throw new Error("Staff performance scope mismatch");
    setReport(response);
  }

  async function saveRate() {
    if (!staffId || !report?.canManage) return;
    const match = /^(0|[1-9]\d{0,2})(?:[,.](\d{1,2}))?$/.exec(rate.trim());
    const justification = reason.trim();
    if (!match || !justification) {
      setMessage("Yüzde oranını ve değişiklik gerekçesini girin.");
      return;
    }
    const basisPoints =
      Number(match[1]) * 100 + Number((match[2] ?? "").padEnd(2, "0"));
    if (basisPoints > 10000) {
      setMessage("Oran 0 ile 100 arasında olmalıdır.");
      return;
    }
    const fingerprint = JSON.stringify([staffId, basisPoints, justification]);
    const requestId =
      pending.current.get(fingerprint) ??
      `staff-rate-${Date.now()}-${Math.random().toString(36).slice(2)}`;
    pending.current.set(fingerprint, requestId);
    const result = await api.request<Rate>(
      `${base}/${encodeURIComponent(staffId)}/commission-rate`,
      "POST",
      { basisPoints, requestId, reason: justification },
    );
    if (
      result.businessId !== businessId ||
      result.staffId !== staffId ||
      result.basisPoints !== basisPoints ||
      result.reason !== justification
    )
      throw new Error("Staff rate scope mismatch");
    pending.current.delete(fingerprint);
    setStaffId(null);
    setMessage("Yeni komisyon oranı kaydedildi.");
    await load();
  }

  return (
    <View style={{ gap: 8 }}>
      <Text style={{ fontWeight: "600" }}>Personel performansı</Text>
      {input("Rapor ayı (YYYY-AA)", month, (value) =>
        setMonth(value.slice(0, 7)),
      )}
      {button("Personel raporunu göster", load, true)}
      {!!message && <Text accessibilityRole="alert">{message}</Text>}
      {report && (
        <>
          <Text>
            {report.month} · {report.timezone}
          </Text>
          <Text>
            Komisyon tahmini, tamamlanan hizmet tutarı ve o tarihte geçerli oran
            üzerinden hesaplanır.
          </Text>
          {!report.rows.length && <Text>Personel kaydı bulunamadı.</Text>}
          {report.rows.map((row) => (
            <View key={row.staffId} style={{ gap: 6 }}>
              <Text style={{ fontWeight: "600" }}>{row.name}</Text>
              <Text>
                {row.scheduled} planlanan · {row.completed} tamamlanan ·{" "}
                {row.cancelled} iptal · {row.noShow} gelmedi
              </Text>
              {row.totals.map((total) => (
                <View key={total.currency}>
                  <Text>
                    Hizmet tutarı ·{" "}
                    {formatMinorUnits(
                      total.completedServiceMinor,
                      total.currency,
                    )}
                  </Text>
                  <Text>
                    Tahmini komisyon ·{" "}
                    {formatMinorUnits(
                      total.commissionPreviewMinor,
                      total.currency,
                    )}
                  </Text>
                  {total.withoutRate > 0 && (
                    <Text>
                      {total.withoutRate} tamamlanan hizmette oran kaydı yok.
                    </Text>
                  )}
                </View>
              ))}
              {row.posted?.map((entry) => (
                <View key={entry.currency}>
                  <Text>
                    Dönemde tahakkuk ·{" "}
                    {formatMinorUnits(entry.accruedMinor, entry.currency)}
                  </Text>
                  <Text>
                    Dönemde ödenen ·{" "}
                    {formatMinorUnits(entry.paidMinor, entry.currency)}
                  </Text>
                  <Text>
                    Dönem sonu ödenmemiş ·{" "}
                    {formatMinorUnits(entry.unpaidMinor, entry.currency)}
                  </Text>
                  <Text>
                    Açtığı adisyonlardaki brüt ürün bedeli ·{" "}
                    {formatMinorUnits(entry.productMinor, entry.currency)}
                  </Text>
                </View>
              ))}
              {button(
                earningStaff === row.staffId
                  ? "Hareketleri kapat"
                  : `${row.name} prim ve ödeme kayıtları`,
                async () =>
                  setEarningStaff((current) =>
                    current === row.staffId ? null : row.staffId,
                  ),
                true,
              )}
              {earningStaff === row.staffId && (
                <BusinessStaffEarnings
                  api={api}
                  businessId={businessId}
                  staffId={row.staffId}
                  canManage={report.canManage}
                  active={row.isActive}
                  button={button}
                  input={input}
                />
              )}
              {row.currentRate && (
                <Text>
                  Güncel oran · %
                  {percent.format(row.currentRate.basisPoints / 100)} ·{" "}
                  {row.currentRate.reason}
                </Text>
              )}
              {row.isActive &&
                report.canManage &&
                button(
                  `${row.name} komisyon oranını düzenle`,
                  async () => {
                    setStaffId(row.staffId);
                    setRate("");
                    setReason("");
                    setMessage("");
                  },
                  true,
                )}
              {staffId === row.staffId && (
                <>
                  {input("Komisyon oranı (%)", rate, (value) =>
                    setRate(value.slice(0, 6)),
                  )}
                  {input("Oran değişikliği gerekçesi", reason, (value) =>
                    setReason(value.slice(0, 500)),
                  )}
                  {button("Komisyon oranını kaydet", saveRate)}
                  {button(
                    "Oran düzenlemeyi kapat",
                    async () => setStaffId(null),
                    true,
                  )}
                </>
              )}
            </View>
          ))}
        </>
      )}
    </View>
  );
}
