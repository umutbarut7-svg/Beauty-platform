import { useEffect, useRef, useState } from "react";
import { Pressable, TextInput, View } from "react-native";
import {
  financialReconciliation,
  formatMinorUnits,
  type MvpApiClient,
} from "@beauty-platform/types";
import { AppText as Text, useOrzellPalette } from "./ui";
import { compareTender, type Comparison } from "./financial-reconciliation";

type Props = {
  api: MvpApiClient;
  businessId: string;
  busy: boolean;
  run: (action: () => Promise<void>) => Promise<void>;
  initialDay?: string;
  completedThrough?: string;
};
const money = (value: string) => formatMinorUnits(value, "TRY");
export function ManualTenderComparison({
  api,
  businessId,
  busy,
  run,
  initialDay = "",
  completedThrough,
}: Props) {
  const palette = useOrzellPalette();
  const [result, setResult] = useState<Comparison | null>(null);
  const safeInitialDay = financialReconciliation.canCompareManualTenderDay(
    initialDay,
    completedThrough,
  )
    ? initialDay
    : "";
  const [form, setForm] = useState(() =>
    financialReconciliation.emptyManualTenderForm(safeInitialDay),
  );
  const [message, setMessage] = useState("");
  const epoch = useRef(0),
    locked = useRef(false);
  useEffect(() => {
    setResult(null);
    setForm(financialReconciliation.emptyManualTenderForm(safeInitialDay));
    setMessage("");
    return () => {
      epoch.current++;
      locked.current = false;
    };
  }, [api, businessId, safeInitialDay, completedThrough]);
  const dayReady = financialReconciliation.canCompareManualTenderDay(
    form.day,
    completedThrough,
  );
  async function compare() {
    if (locked.current || !dayReady) return;
    locked.current = true;
    const current = ++epoch.current;
    setResult(null);
    setMessage("");
    try {
      const value = await compareTender(
        api,
        businessId,
        financialReconciliation.prepareManualTenderComparison(
          form,
          completedThrough,
        ),
      );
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
  const change = <K extends keyof financialReconciliation.ManualTenderForm>(
    key: K,
    value: financialReconciliation.ManualTenderForm[K],
  ) => {
    if (!locked.current) {
      setForm((prior) =>
        financialReconciliation.changeManualTenderForm(prior, key, value),
      );
      setResult(null);
      setMessage(
        (key === "day" || key === "method") &&
          form[key] !== value &&
          (form.evidenceId || form.collected || form.refunded)
          ? "Gün veya ödeme yöntemi değişti; önceki ekstre beyanı temizlendi."
          : "",
      );
    }
  };
  const link = (label: string, action: () => void, unavailable = false) => (
    <Pressable
      accessibilityRole="button"
      accessibilityState={{ disabled: busy || unavailable }}
      disabled={busy || unavailable}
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
    needsDay = true,
  ) => (
    <TextInput
      accessibilityLabel={label}
      placeholder={label}
      value={value}
      onChangeText={setter}
      editable={!busy && (!needsDay || dayReady)}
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
      accessibilityState={{
        selected: selected === value,
        disabled: busy || !dayReady,
      }}
      disabled={busy || !dayReady}
      onPress={() => setter(value)}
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
        Banka / POS ekstresi ön karşılaştırması
      </Text>
      <Text>
        Bir tamamlanmış işletme günü için ekstredeki brüt tahsilat ve iadeleri
        ayrı girin; iade yoksa 0 yazın. Tutarlar kullanıcı beyanıdır; ekstre
        doğrulanmaz veya saklanmaz. Net banka ödemesi brüt tahsilatla
        karşılaştırılamaz.
      </Text>
      {field(
        "Ekstre tarihi (YYYY-AA-GG)",
        form.day,
        (v) => change("day", v),
        10,
        false,
        false,
      )}
      {completedThrough && (
        <>
          <Text>
            Son tamamlanmış işletme günü: {completedThrough}. Açık gün
            karşılaştırılamaz.
          </Text>
          {form.day !== completedThrough &&
            link("Son tamamlanmış günü seç", () =>
              change("day", completedThrough),
            )}
        </>
      )}
      {!dayReady && <Text>Önce tamamlanmış bir işletme günü seçin.</Text>}
      <View style={{ flexDirection: "row", gap: 8 }}>
        {option("POS", form.method, (v) => change("method", v), "POS")}
        {option(
          "BANK_TRANSFER",
          form.method,
          (v) => change("method", v),
          "Havale",
        )}
      </View>
      {field(
        "Ekstre referansı (hesap numarası yazmayın)",
        form.evidenceId,
        (v) => change("evidenceId", v),
        128,
      )}
      {field(
        "Ekstre tahsilat toplamı (TL)",
        form.collected,
        (v) => change("collected", v),
        20,
        true,
      )}
      {field(
        "Ekstre iade toplamı (TL)",
        form.refunded,
        (v) => change("refunded", v),
        20,
        true,
      )}
      <Text>Ekstre kapsamı</Text>
      <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 8 }}>
        {option(
          "COMPLETE",
          form.coverage,
          (v) => change("coverage", v),
          "Tam gün",
        )}
        {option(
          "PARTIAL",
          form.coverage,
          (v) => change("coverage", v),
          "Kısmi",
        )}
        {option(
          "UNKNOWN",
          form.coverage,
          (v) => change("coverage", v),
          "Bilinmiyor",
        )}
      </View>
      <Text>Tutarın niteliği</Text>
      <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 8 }}>
        {option(
          "GROSS_TRANSACTIONS",
          form.basis,
          (v) => change("basis", v),
          "Brüt işlemler",
        )}
        {option(
          "NET_SETTLEMENT",
          form.basis,
          (v) => change("basis", v),
          "Net banka ödemesi",
        )}
        {option("UNKNOWN", form.basis, (v) => change("basis", v), "Bilinmiyor")}
      </View>
      {link("Ön karşılaştırmayı hesapla", () => void run(compare), !dayReady)}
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
