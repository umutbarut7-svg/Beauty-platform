import { TenderRing, tenderColor } from "./TenderRing";
import { useCallback, useEffect, useRef, useState } from "react";
import { Pressable, TextInput, View } from "react-native";
import {
  financialReconciliation,
  formatMinorUnits,
  type MvpApiClient,
} from "@beauty-platform/types";
import { AppText as Text, useOrzellPalette } from "./ui";
import {
  readDailyClose,
  validDay,
  dailyTenderBreakdown,
  type DailyReport,
} from "./daily-close";
import { StudioIcon } from "./StudioIcon";
import { SignedTenderComparison } from "./SignedTenderComparison";
import { ManualTenderComparison } from "./ManualTenderComparison";
type Props = {
  api: MvpApiClient;
  authScopeKey: string;
  businessId: string;
  busy: boolean;
  run: (action: () => Promise<void>) => Promise<void>;
};
const names = { CASH: "Nakit", POS: "POS", BANK_TRANSFER: "Havale" };
const money = (value: string, currency: string) =>
  currency === "TRY"
    ? formatMinorUnits(value, currency)
    : value + " " + currency + " (alt birim)";
export function DailyClose(props: Props) {
  if (!props.authScopeKey.trim()) return null;
  return (
    <Panel
      key={JSON.stringify([props.authScopeKey, props.businessId])}
      {...props}
    />
  );
}
function Panel({ api, businessId, busy, run }: Props) {
  const palette = useOrzellPalette();
  const [day, setDay] = useState("");
  const [dateOpen, setDateOpen] = useState(false);
  const [report, setReport] = useState<DailyReport | null>(null);
  const [failed, setFailed] = useState(false);
  const [reading, setReading] = useState(false);
  const [details, setDetails] = useState(false);
  const [manualOpen, setManualOpen] = useState(false);
  const epoch = useRef(0),
    locked = useRef(false);
  const load = useCallback(
    async (requestedDay?: string) => {
      if (locked.current) return;
      locked.current = true;
      const current = ++epoch.current;
      setReading(true);
      setReport(null);
      setManualOpen(false);
      setFailed(false);
      try {
        const result = await readDailyClose(api, businessId, requestedDay);
        if (current === epoch.current) setReport(result);
      } catch (error) {
        if (current === epoch.current) {
          setFailed(true);
          throw error;
        }
      } finally {
        if (current === epoch.current) {
          locked.current = false;
          setReading(false);
        }
      }
    },
    [api, businessId],
  );
  useEffect(() => {
    let active = true;
    setReport(null);
    setFailed(false);
    setDay("");
    setDateOpen(false);
    setDetails(false);
    void Promise.resolve().then(() => {
      if (active) void load().catch(() => {});
    });
    return () => {
      active = false;
      epoch.current++;
      locked.current = false;
    };
  }, [load]);
  const reportDay = report?.day ?? day.trim();
  // Calendar arithmetic starts with the server-confirmed business day, never
  // the device's local date or a UTC conversion of a user's wall-clock time.
  const previous = report ? new Date(report.day + "T00:00:00.000Z") : null;
  if (previous) previous.setUTCDate(previous.getUTCDate() - 1);
  const previousDay = previous?.toISOString().slice(0, 10);
  const disabled = busy || reading;
  const quickDay = (requested?: string) => {
    if (locked.current || disabled) return;
    setDay(requested ?? "");
    setDetails(false);
    setDateOpen(false);
    void run(() => load(requested));
  };
  return (
    <View style={{ gap: 10 }}>
      <View
        style={{
          flexDirection: "row",
          alignItems: "center",
          justifyContent: "space-between",
          gap: 8,
        }}
      >
        <Text
          accessibilityRole="header"
          style={{ fontSize: 18, fontWeight: "600", flex: 1 }}
        >
          Gün sonu mutabakatı
        </Text>
        <Pressable
          style={{
            minHeight: 44,
            justifyContent: "center",
            paddingHorizontal: 5,
          }}
          accessibilityRole="button"
          accessibilityLabel={
            report ? "Gün sonu raporunu yenile" : "Gün sonu raporunu yükle"
          }
          accessibilityState={{ disabled }}
          disabled={disabled}
          onPress={() => void run(() => load(day.trim() || undefined))}
        >
          <Text
            style={{ color: palette.lavender, fontWeight: "600", fontSize: 13 }}
          >
            {reading ? "Yükleniyor…" : report ? "Yenile" : "Yükle"}
          </Text>
        </Pressable>
      </View>
      <View style={{ flexDirection: "row", gap: 6 }}>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Bugünün raporunu getir"
          accessibilityState={{ disabled }}
          disabled={disabled}
          style={{
            flex: 1,
            minHeight: 44,
            justifyContent: "center",
            alignItems: "center",
            borderRadius: 12,
            borderWidth: 1,
            borderColor: palette.border,
            backgroundColor:
              report && !day.trim() ? palette.raised : palette.surface,
          }}
          onPress={() => quickDay()}
        >
          <Text
            style={{ color: palette.lavender, fontWeight: "600", fontSize: 13 }}
          >
            Bugün
          </Text>
        </Pressable>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Önceki günün raporunu getir"
          accessibilityState={{ disabled: disabled || !validDay(previousDay) }}
          disabled={disabled || !validDay(previousDay)}
          style={{
            flex: 1,
            minHeight: 44,
            justifyContent: "center",
            alignItems: "center",
            borderRadius: 12,
            borderWidth: 1,
            borderColor: palette.border,
            opacity: validDay(previousDay) ? 1 : 0.5,
          }}
          onPress={() => {
            if (validDay(previousDay)) quickDay(previousDay);
          }}
        >
          <Text style={{ fontSize: 13 }}>Önceki gün</Text>
        </Pressable>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={
            dateOpen ? "Tarih seçimini kapat" : "Rapor tarihi seç"
          }
          accessibilityState={{ expanded: dateOpen, disabled }}
          disabled={disabled}
          onPress={() => setDateOpen((open) => !open)}
          style={{
            flex: 1,
            minHeight: 44,
            justifyContent: "center",
            alignItems: "center",
            borderRadius: 12,
            borderWidth: 1,
            borderColor: palette.border,
            backgroundColor: dateOpen ? palette.raised : palette.surface,
          }}
        >
          <Text style={{ fontSize: 13 }}>
            {dateOpen ? "Kapat" : "Tarih seç"}
          </Text>
        </Pressable>
      </View>
      {dateOpen && (
        <View style={{ gap: 5 }}>
          <TextInput
            accessibilityLabel="Rapor tarihi"
            placeholder="YYYY-AA-GG (boş: bugün)"
            placeholderTextColor={palette.muted}
            value={day}
            onChangeText={(v) => {
              if (!locked.current) {
                setDay(v);
                setReport(null);
                setFailed(false);
                setDetails(false);
              }
            }}
            editable={!disabled}
            maxLength={10}
            style={{
              color: palette.text,
              borderWidth: 1,
              borderColor: palette.border,
              borderRadius: 12,
              padding: 10,
              minHeight: 48,
            }}
          />
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Seçilen tarihin raporunu yükle"
            accessibilityState={{ disabled }}
            disabled={disabled}
            style={{
              minHeight: 44,
              justifyContent: "center",
              alignItems: "center",
              backgroundColor: palette.raised,
              borderRadius: 12,
            }}
            onPress={() =>
              void run(async () => {
                await load(day.trim() || undefined);
                setDateOpen(false);
              })
            }
          >
            <Text style={{ color: palette.lavender, fontWeight: "600" }}>
              Raporu getir
            </Text>
          </Pressable>
        </View>
      )}
      <Text style={{ color: palette.muted, fontSize: 12 }}>
        İşletme saat dilimine göre kayıtlı tahsilatlar, iadeler ve kasa
        sonuçları.
      </Text>
      {failed && <Text accessibilityRole="alert">Rapor doğrulanamadı.</Text>}
      {report && (
        <>
          <Text>
            {report.day} · {report.timezone}
          </Text>
          {!report.totals.length && <Text>Bu gün finans kaydı yok.</Text>}
          {report.totals.map((row) => (
            <View key={row.currency} style={{ gap: 8 }}>
              <View
                style={{
                  padding: 14,
                  borderWidth: 1,
                  borderColor: palette.border,
                  borderRadius: 16,
                  backgroundColor: palette.raised,
                  gap: 5,
                }}
              >
                <View
                  style={{
                    flexDirection: "row",
                    flexWrap: "wrap",
                    alignItems: "center",
                    gap: 14,
                  }}
                >
                  {BigInt(row.collectedMinor) > 0n && (
                    <TenderRing
                      center={palette.raised}
                      parts={dailyTenderBreakdown(row).map((t) => ({
                        method: t.method,
                        share:
                          Number(
                            (BigInt(t.collectedMinor) * 1000000n) /
                              BigInt(row.collectedMinor),
                          ) / 1000000,
                      }))}
                    />
                  )}
                  <View
                    style={{
                      flexGrow: 1,
                      flexBasis: 144,
                      paddingLeft: 10,
                      gap: 5,
                    }}
                  >
                    <View
                      style={{
                        flexDirection: "row",
                        gap: 8,
                        alignItems: "center",
                      }}
                    >
                      <StudioIcon name="insights" size={17} />
                      <Text style={{ color: palette.muted }}>
                        Günlük tahsilat · {row.currency}
                      </Text>
                    </View>
                    <Text style={{ fontSize: 27, fontWeight: "700" }}>
                      {money(row.collectedMinor, row.currency)}
                    </Text>
                    <Text style={{ color: palette.muted }}>
                      İade · {money(row.refundedMinor, row.currency)}
                    </Text>
                  </View>
                </View>
              </View>
              <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 7 }}>
                {dailyTenderBreakdown(row).map((t) => (
                  <View
                    key={t.method ?? "unknown"}
                    style={{
                      flexGrow: 1,
                      flexBasis: 95,
                      minWidth: 90,
                      borderWidth: 1,
                      borderColor: palette.border,
                      borderRadius: 12,
                      padding: 10,
                      gap: 5,
                      backgroundColor: palette.surface,
                    }}
                  >
                    <Text style={{ fontSize: 13, color: palette.lavender }}>
                      <Text style={{ color: tenderColor(t.method) }}>● </Text>
                      {t.method ? names[t.method] : "Yöntemi bilinmeyen"}
                    </Text>
                    <Text style={{ fontSize: 16, fontWeight: "700" }}>
                      {money(t.collectedMinor, row.currency)}
                    </Text>
                    <Text style={{ fontSize: 12, color: palette.muted }}>
                      İade {money(t.refundedMinor, row.currency)}
                    </Text>
                  </View>
                ))}
              </View>
            </View>
          ))}
          <Pressable
            accessibilityRole="button"
            accessibilityState={{ expanded: details }}
            onPress={() => setDetails((v) => !v)}
            style={{
              minHeight: 48,
              justifyContent: "center",
              padding: 10,
              borderRadius: 12,
              borderWidth: 1,
              borderColor: palette.border,
            }}
          >
            <Text style={{ color: palette.lavender }}>
              {details
                ? "Gün sonu ayrıntılarını gizle"
                : "Gün sonu ayrıntılarını aç"}
            </Text>
          </Pressable>
          {details && (
            <>
              {report.totals.map((row) => (
                <View key={row.currency} style={{ gap: 6 }}>
                  <Text style={{ fontWeight: "600" }}>{row.currency}</Text>
                  <Text>
                    Tahsilat: {money(row.collectedMinor, row.currency)}
                  </Text>
                  <Text>İade: {money(row.refundedMinor, row.currency)}</Text>
                  <Text>
                    Komisyon: {money(row.commissionMinor, row.currency)}
                  </Text>
                  <Text>
                    Platform ücreti: {money(row.platformFeeMinor, row.currency)}
                  </Text>
                  <Text>
                    Kayıtlı indirim: {money(row.discountMinor, row.currency)}
                  </Text>
                  <Text>
                    Net kayıtlı gelir: {money(row.netMinor, row.currency)}
                  </Text>
                  {row.operatingExpenseMinor !== null && (
                    <Text>
                      Net işletme gideri{" "}
                      {money(row.operatingExpenseMinor, row.currency)}
                    </Text>
                  )}
                  {row.personnel && (
                    <>
                      <Text>
                        Gün içi personel hakedişi:{" "}
                        {money(row.personnel.accruedMinor, row.currency)}
                      </Text>
                      <Text>
                        Gün içi personel ödemesi:{" "}
                        {money(row.personnel.paidMinor, row.currency)}
                      </Text>
                      <Text>
                        Gün sonu ödenmemiş hakediş:{" "}
                        {money(row.personnel.unpaidMinor, row.currency)}
                      </Text>
                      <Text>
                        Brüt ürün adisyon değeri (tahsilat değil):{" "}
                        {money(row.personnel.productMinor, row.currency)}
                      </Text>
                    </>
                  )}
                  {row.staff.map((s) => (
                    <View key={s.actorId ?? "unknown"} style={{ gap: 3 }}>
                      <Text>
                        {s.name ?? "İşlemi yapan kişi adı bilinmiyor"} ·{" "}
                        {s.ticketCount} adisyon
                      </Text>
                      <Text>
                        Tahsilat {money(s.collectedMinor, row.currency)} · İade{" "}
                        {money(s.refundedMinor, row.currency)}
                      </Text>
                      <Text>
                        Kasa giriş {money(s.cashInMinor, row.currency)} · Çıkış{" "}
                        {money(s.cashOutMinor, row.currency)}
                      </Text>
                    </View>
                  ))}
                </View>
              ))}
              <Text style={{ fontWeight: "600" }}>Kasa vardiyaları</Text>
              {!report.shifts.length && (
                <Text>Bu güne ait kasa vardiyası yok.</Text>
              )}
              {report.shifts.map((s) => (
                <View key={s.id} style={{ gap: 3 }}>
                  <Text>
                    {s.carriedIn ? "Önceki günden devreden · " : ""}
                    {s.closed ? "Kapalı" : "Gün sonunda açık"} ·{" "}
                    {new Date(s.openedAt).toLocaleString("tr-TR", {
                      timeZone: report.timezone,
                    })}
                  </Text>
                  <Text>
                    Açılış: {money(s.openingMinor, s.currency)} ·{" "}
                    {s.openedByName ?? "Adı bilinmiyor"}
                  </Text>
                  {s.closed && (
                    <>
                      <Text>
                        Beklenen: {money(s.expectedClosingMinor!, s.currency)} ·
                        Sayılan: {money(s.countedClosingMinor!, s.currency)}
                      </Text>
                      <Text>
                        Kasa farkı: {money(s.closingVarianceMinor!, s.currency)}{" "}
                        · {s.closedByName ?? "Adı bilinmiyor"}
                      </Text>
                    </>
                  )}
                </View>
              ))}
            </>
          )}
        </>
      )}
      {report && (
        <>
          <Pressable
            accessibilityRole="button"
            accessibilityState={{ expanded: manualOpen, disabled }}
            disabled={disabled}
            onPress={() => setManualOpen((open) => !open)}
            style={{ minHeight: 48, justifyContent: "center" }}
          >
            <Text style={{ color: palette.lavender }}>
              {manualOpen
                ? "Manuel ekstre karşılaştırmasını kapat"
                : financialReconciliation.canCompareManualTenderDay(
                      report.day,
                      report.completedThrough,
                    )
                  ? "Bu günün POS / havale ön karşılaştırmasını aç"
                  : "Tamamlanmış günün POS / havale ön karşılaştırmasını aç"}
            </Text>
          </Pressable>
          {manualOpen && (
            <ManualTenderComparison
              key={report.day}
              initialDay={report.day}
              completedThrough={report.completedThrough}
              api={api}
              businessId={businessId}
              busy={disabled}
              run={run}
            />
          )}
        </>
      )}
      {!report && validDay(reportDay) && (
        <Pressable
          accessibilityRole="button"
          accessibilityState={{ expanded: details }}
          onPress={() => setDetails((v) => !v)}
          style={{ minHeight: 48, justifyContent: "center" }}
        >
          <Text style={{ color: palette.lavender }}>
            {details
              ? "Ekstre karşılaştırmasını gizle"
              : "Ekstre karşılaştırmasını aç"}
          </Text>
        </Pressable>
      )}
      {details &&
        (validDay(reportDay) ? (
          <SignedTenderComparison
            key={reportDay}
            api={api}
            businessId={businessId}
            day={reportDay}
            busy={busy}
            run={run}
          />
        ) : (
          <Text>
            İmzalı ekstrelere bakmak için bir iş günü seç veya bugünün raporunu
            yükle.
          </Text>
        ))}
      <Text>
        Bu rapor banka/POS ekstresi ile eşleştirilmiş mutabakat veya işletme
        kârı değildir. Açık günün tutarları değişebilir.
      </Text>
    </View>
  );
}
