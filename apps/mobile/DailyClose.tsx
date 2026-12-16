import { useEffect, useRef, useState } from "react";
import { Pressable, TextInput, View } from "react-native";
import { formatMinorUnits, type MvpApiClient } from "@beauty-platform/types";
import { AppText as Text, useOrzellPalette } from "./ui";
import { readDailyClose, type DailyReport } from "./daily-close";
import { SignedTenderComparison } from "./SignedTenderComparison";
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
  const [report, setReport] = useState<DailyReport | null>(null);
  const [failed, setFailed] = useState(false);
  const epoch = useRef(0),
    locked = useRef(false);
  useEffect(() => {
    setReport(null);
    setFailed(false);
    setDay("");
    return () => {
      epoch.current++;
      locked.current = false;
    };
  }, [api]);
  async function load() {
    if (locked.current) return;
    locked.current = true;
    const current = ++epoch.current;
    setReport(null);
    setFailed(false);
    try {
      const result = await readDailyClose(
        api,
        businessId,
        day.trim() || undefined,
      );
      if (current === epoch.current) setReport(result);
    } catch (error) {
      if (current === epoch.current) {
        setFailed(true);
        throw error;
      }
    } finally {
      if (current === epoch.current) locked.current = false;
    }
  }
  const reportDay = report?.day ?? day.trim();
  return (
    <View style={{ gap: 10 }}>
      <Text style={{ fontSize: 18, fontWeight: "600" }}>
        Gün sonu mutabakatı
      </Text>
      <Text>
        İşletme saat dilimine göre kayıtlı tahsilatlar, iadeler ve kasa
        sonuçları.
      </Text>
      <TextInput
        accessibilityLabel="Rapor tarihi"
        placeholder="YYYY-AA-GG (boş: bugün)"
        value={day}
        onChangeText={(v) => {
          if (!locked.current) {
            setDay(v);
            setReport(null);
            setFailed(false);
          }
        }}
        editable={!busy}
        maxLength={10}
        style={{
          color: palette.text,
          borderWidth: 1,
          borderColor: palette.border,
          padding: 10,
          minHeight: 48,
        }}
      />
      <Pressable
        style={{ minHeight: 48, justifyContent: "center" }}
        accessibilityRole="button"
        disabled={busy}
        onPress={() => void run(load)}
      >
        <Text style={{ color: palette.lavender }}>Gün sonu raporunu yükle</Text>
      </Pressable>
      {failed && <Text accessibilityRole="alert">Rapor doğrulanamadı.</Text>}
      {report && (
        <>
          <Text>
            {report.day} · {report.timezone}
          </Text>
          {report.totals.map((row) => (
            <View key={row.currency} style={{ gap: 6 }}>
              <Text style={{ fontWeight: "600" }}>{row.currency}</Text>
              <Text>Tahsilat: {money(row.collectedMinor, row.currency)}</Text>
              <Text>İade: {money(row.refundedMinor, row.currency)}</Text>
              <Text>Komisyon: {money(row.commissionMinor, row.currency)}</Text>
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
              {row.tenders.map((t) => (
                <Text key={t.method ?? "unknown"}>
                  {t.method ? names[t.method] : "Yöntemi bilinmeyen"} · Tahsilat{" "}
                  {money(t.collectedMinor, row.currency)} · İade{" "}
                  {money(t.refundedMinor, row.currency)}
                </Text>
              ))}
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
                    Kasa farkı: {money(s.closingVarianceMinor!, s.currency)} ·{" "}
                    {s.closedByName ?? "Adı bilinmiyor"}
                  </Text>
                </>
              )}
            </View>
          ))}
        </>
      )}
      {/^\d{4}-\d{2}-\d{2}$/.test(reportDay) ? (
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
      )}
      <Text>
        Bu rapor banka/POS ekstresi ile eşleştirilmiş mutabakat veya işletme
        kârı değildir. Açık günün tutarları değişebilir.
      </Text>
    </View>
  );
}
