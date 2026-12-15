import { Comparisons, useOpeningRead } from "./Comparisons";
import { useEffect, useRef, useState } from "react";
import { Pressable, TextInput, View } from "react-native";
import { formatMinorUnits, type MvpApiClient } from "@beauty-platform/types";
import { AppText as Text, useOrzellPalette } from "./ui";
import { tryMinor } from "./financial-cash";
import { TenderLinks } from "./TenderLinks";
import {
  compareTender,
  readRevenueSummary,
  type ComparisonInput,
  type Comparison,
  type RevenueSummary,
} from "./financial-reconciliation";
type Props = {
  api: MvpApiClient;
  authScopeKey: string;
  businessId: string;
  busy: boolean;
  run: (action: () => Promise<void>) => Promise<void>;
};
const money = (v: string, currency = "TRY") => formatMinorUnits(v, currency);
export function FinancialReconciliation(props: Props) {
  if (!props.authScopeKey.trim()) return null;
  return (
    <View style={{ gap: 16 }}>
      <Panel
        key={JSON.stringify([props.authScopeKey, props.businessId])}
        {...props}
      />
      <TenderLinks {...props} />
    </View>
  );
}
function Panel({ api, businessId, busy: parentBusy, run }: Props) {
  const palette = useOrzellPalette();
  const first = useOpeningRead(() => load());
  const busy = parentBusy || first === "loading";
  const [summary, setSummary] = useState<RevenueSummary | null>(null);
  const [result, setResult] = useState<Comparison | null>(null);
  const [day, setDay] = useState("");
  const [method, setMethod] = useState<ComparisonInput["method"]>("POS");
  const [coverage, setCoverage] =
    useState<ComparisonInput["coverage"]>("UNKNOWN");
  const [basis, setBasis] = useState<ComparisonInput["basis"]>("UNKNOWN");
  const [reference, setReference] = useState("");
  const [collected, setCollected] = useState("");
  const [refunded, setRefunded] = useState("");
  const [message, setMessage] = useState("");
  const epoch = useRef(0),
    locked = useRef(false);
  useEffect(() => {
    setSummary(null);
    setResult(null);
    setDay("");
    setReference("");
    setCollected("");
    setRefunded("");
    setCoverage("UNKNOWN");
    setBasis("UNKNOWN");
    setMessage("");
    return () => {
      epoch.current++;
      locked.current = false;
    };
  }, [api]);
  async function load() {
    if (locked.current) return;
    locked.current = true;
    const current = ++epoch.current;
    setSummary(null);
    setMessage("");
    try {
      const value = await readRevenueSummary(api, businessId);
      if (current === epoch.current) setSummary(value);
    } finally {
      if (current === epoch.current) locked.current = false;
    }
  }
  async function compare() {
    if (locked.current) return;
    locked.current = true;
    const current = ++epoch.current;
    setResult(null);
    setMessage("");
    try {
      const value = await compareTender(api, businessId, {
        day: day.trim(),
        currency: "TRY",
        method,
        coverage,
        basis,
        evidenceId: reference.trim(),
        collectedMinor: tryMinor(collected),
        refundedMinor: tryMinor(refunded),
      });
      if (current === epoch.current) setResult(value);
    } catch (error) {
      if (current === epoch.current) {
        setMessage(
          "Ekstre karşılaştırması oluşturulamadı; tarihi ve tutarları kontrol edin.",
        );
        throw error;
      }
    } finally {
      if (current === epoch.current) locked.current = false;
    }
  }
  const change = <T,>(setter: (v: T) => void, value: T) => {
    if (!locked.current) {
      setter(value);
      setResult(null);
    }
  };
  const link = (label: string, action: () => void) => (
    <Pressable
      accessibilityRole="button"
      disabled={busy}
      onPress={action}
      style={{ paddingVertical: 8 }}
    >
      <Text style={{ color: palette.lavender }}>{label}</Text>
    </Pressable>
  );
  const field = (
    label: string,
    value: string,
    setter: (v: string) => void,
    maxLength: number,
    numeric = false,
  ) => (
    <TextInput
      accessibilityLabel={label}
      placeholder={label}
      value={value}
      onChangeText={(v) => change(setter, v)}
      editable={!busy}
      maxLength={maxLength}
      keyboardType={numeric ? "decimal-pad" : "default"}
      style={{
        color: palette.text,
        borderColor: palette.border,
        borderWidth: 1,
        padding: 8,
      }}
    />
  );
  const option = <T extends string>(
    value: T,
    selected: T,
    setter: (v: T) => void,
    label: string,
  ) => (
    <Pressable
      key={value}
      accessibilityRole="button"
      accessibilityState={{ selected: selected === value }}
      disabled={busy}
      onPress={() => change(setter, value)}
      style={{
        padding: 8,
        backgroundColor: selected === value ? palette.raised : palette.surface,
      }}
    >
      <Text>{label}</Text>
    </Pressable>
  );
  return (
    <View style={{ gap: 10 }}>
      <Text style={{ fontSize: 18, fontWeight: "600" }}>
        Son 30 günlük finans özeti
      </Text>
      <Text>
        Bugün hariç son 30 tamamlanmış gün. Kayıtlı gelirler, işletme kârı veya
        doğrulanmış banka bakiyesi değildir.
      </Text>
      {first === "failed" && !summary && (
        <Text accessibilityRole="alert">Gelir özeti alınamadı.</Text>
      )}
      {link(
        first === "loading" ? "Özet hazırlanıyor…" : "Gelir özetini yenile",
        () => void run(load),
      )}
      {summary && (
        <>
          <Text>
            {[
              Date.parse(summary.start),
              Date.parse(summary.endExclusive) - 86400000,
            ]
              .map((v) =>
                new Date(v).toLocaleDateString("tr-TR", { timeZone: "UTC" }),
              )
              .join(" – ")}
          </Text>
          {!summary.fullHistoryPossible && (
            <Text>İşletme kayıt geçmişi 30 günü kapsamıyor.</Text>
          )}
          {!summary.totals.length && (
            <Text>Bu dönemde finans kaydı bulunamadı.</Text>
          )}
          {summary.totals.map((t) => (
            <View key={t.currency} style={{ gap: 4 }}>
              <Comparisons
                title={"Tahsilat ve kesintiler · " + t.currency}
                rows={[
                  ["Tahsilat", t.grossRevenueMinor],
                  ["İade", t.refundsMinor],
                  ["Komisyon", t.commissionMinor],
                  ["Platform", t.platformFeeMinor],
                ].map(([name, value]) => ({
                  name: name!,
                  value: value!,
                  display: money(value!, t.currency),
                }))}
              />
              <Text>
                Net kayıtlı gelir: {money(t.netRevenueMinor, t.currency)}
              </Text>
            </View>
          ))}
        </>
      )}
      <Text style={{ fontSize: 18, fontWeight: "600" }}>
        Banka / POS ekstresi ön karşılaştırması
      </Text>
      <Text>
        Bir tamamlanmış işletme günü için ekstredeki brüt tahsilat ve iadeleri
        ayrı girin. Tutarlar kullanıcı beyanıdır; ekstre doğrulanmaz veya
        saklanmaz. Net banka ödemesi brüt tahsilatla karşılaştırılamaz.
      </Text>
      {field("Ekstre tarihi (YYYY-AA-GG)", day, setDay, 10)}
      <View style={{ flexDirection: "row", gap: 8 }}>
        {option("POS", method, setMethod, "POS")}
        {option("BANK_TRANSFER", method, setMethod, "Havale")}
      </View>
      {field(
        "Ekstre referansı (hesap numarası yazmayın)",
        reference,
        setReference,
        128,
      )}
      {field("Ekstre tahsilat toplamı (TL)", collected, setCollected, 20, true)}
      {field("Ekstre iade toplamı (TL)", refunded, setRefunded, 20, true)}
      <Text>Ekstre kapsamı</Text>
      <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 8 }}>
        {option("COMPLETE", coverage, setCoverage, "Tam gün")}
        {option("PARTIAL", coverage, setCoverage, "Kısmi")}
        {option("UNKNOWN", coverage, setCoverage, "Bilinmiyor")}
      </View>
      <Text>Tutarın niteliği</Text>
      <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 8 }}>
        {option("GROSS_TRANSACTIONS", basis, setBasis, "Brüt işlemler")}
        {option("NET_SETTLEMENT", basis, setBasis, "Net banka ödemesi")}
        {option("UNKNOWN", basis, setBasis, "Bilinmiyor")}
      </View>
      {link("Ön karşılaştırmayı hesapla", () => void run(compare))}
      {message ? <Text accessibilityRole="alert">{message}</Text> : null}
      {result && (
        <>
          <Text>
            {result.day} · {result.timezone}
          </Text>
          <Text>
            {result.status === "MANUAL_TOTALS_EQUAL"
              ? "Girilen toplamlar eşit — harici kanıt doğrulanmadı."
              : result.status === "REVIEW_REQUIRED"
                ? "İnceleme gerekli"
                : "Karşılaştırma için yeterli kanıt yok"}
          </Text>
          <Text>
            ORZELL tahsilat: {money(result.ledgerCollectedMinor)} · Ekstre
            beyanı: {money(result.observedCollectedMinor)}
          </Text>
          <Text>
            ORZELL iade: {money(result.ledgerRefundedMinor)} · Ekstre beyanı:{" "}
            {money(result.observedRefundedMinor)}
          </Text>
          <Text>
            Ödeme yöntemi bilinmeyen kayıt sayısı: {result.unknownTenderCount}
          </Text>
          {result.collectionVarianceMinor !== null && (
            <Text>
              Tahsilat farkı (ekstre − ORZELL):{" "}
              {money(result.collectionVarianceMinor)}
            </Text>
          )}
          {result.refundVarianceMinor !== null && (
            <Text>
              İade farkı (ekstre − ORZELL): {money(result.refundVarianceMinor)}
            </Text>
          )}
          <Text>
            İşlem bazında banka eşleştirmesi yapılmadı; finans kaydı
            değiştirilmedi.
          </Text>
        </>
      )}
    </View>
  );
}
