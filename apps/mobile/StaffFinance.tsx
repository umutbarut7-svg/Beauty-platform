import { Comparisons, useOpeningRead } from "./Comparisons";
import { useEffect, useRef, useState } from "react";
import { Pressable, TextInput, View } from "react-native";
import {
  ApiError,
  formatMinorUnits,
  type MvpApiClient,
} from "@beauty-platform/types";
import { AppText as Text, useOrzellPalette } from "./ui";
import { tryMinor } from "./financial-cash";
import { submitStaffRecovery } from "./sales-recovery";
import { SalesRecoveryGate, useSalesRecoveryAccess } from "./SalesRecoveryGate";
import {
  readStaffReport,
  readEarnings,
  type StaffReport,
  type StaffCommand,
  type Earning,
} from "./staff-finance";
type Props = {
  api: MvpApiClient;
  authScopeKey: string;
  businessId: string;
  busy: boolean;
  run: (action: () => Promise<void>) => Promise<void>;
};
const money = (v: string, currency: string) =>
  currency === "TRY"
    ? formatMinorUnits(v, currency)
    : v + " " + currency + " (alt birim)";
const newKey = () =>
  "staff-" + Date.now() + "-" + Math.random().toString(36).slice(2);
export function StaffFinance(props: Props) {
  if (!props.authScopeKey.trim()) return null;
  return (
    <SalesRecoveryGate {...props}>
      <Report
        key={JSON.stringify([props.authScopeKey, props.businessId])}
        {...props}
      />
    </SalesRecoveryGate>
  );
}
function Report(props: Props) {
  const palette = useOrzellPalette();
  const { api, businessId, busy: parentBusy, run } = props;
  const first = useOpeningRead(() => load());
  const busy = parentBusy || first === "loading";
  const [month, setMonth] = useState("");
  const [report, setReport] = useState<StaffReport | null>(null);
  const [selected, setSelected] = useState<string | null>(null);
  const [message, setMessage] = useState("");
  const epoch = useRef(0),
    locked = useRef(false);
  useEffect(() => {
    setReport(null);
    setSelected(null);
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
    setReport(null);
    setSelected(null);
    setMessage("");
    try {
      const r = await readStaffReport(
        api,
        businessId,
        month.trim() || undefined,
      );
      if (current === epoch.current) setReport(r);
    } catch (error) {
      if (current === epoch.current) {
        setMessage("Personel raporu doğrulanamadı.");
        throw error;
      }
    } finally {
      if (current === epoch.current) locked.current = false;
    }
  }
  const member = report?.rows.find((row) => row.staffId === selected);
  return (
    <View style={{ gap: 10 }}>
      <Text style={{ fontSize: 18, fontWeight: "600" }}>
        Personel kazançları ve komisyon
      </Text>
      <TextInput
        accessibilityLabel="Rapor ayı"
        placeholder="YYYY-AA (boş: bu ay)"
        maxLength={7}
        value={month}
        editable={!busy}
        onChangeText={(value) => {
          if (!locked.current) {
            setMonth(value);
            setReport(null);
            setSelected(null);
          }
        }}
        style={{
          color: palette.text,
          borderColor: palette.border,
          borderWidth: 1,
          padding: 8,
        }}
      />
      <Pressable
        accessibilityRole="button"
        disabled={busy}
        onPress={() => void run(load)}
      >
        <Text style={{ color: palette.lavender }}>
          {first === "loading"
            ? "Rapor hazırlanıyor…"
            : month
              ? "Seçili ayı göster"
              : "Raporu yenile"}
        </Text>
      </Pressable>
      {message ? <Text accessibilityRole="alert">{message}</Text> : null}
      {report && (
        <>
          <Text>
            {new Date(report.month + "-01T12:00:00Z").toLocaleDateString(
              "tr-TR",
              { month: "long", year: "numeric", timeZone: "UTC" },
            )}
          </Text>
          {!report.canManage && <Text>Yalnızca görüntüleme yetkisi.</Text>}
          <Text style={{ color: palette.muted }}>
            Prim tahmini her uzmanın kendi tamamladığı hizmetlerin bedeline ve
            işlem tarihinde geçerli oranına göre hesaplanır.
          </Text>
          <Comparisons
            title="Tamamlanan hizmetler · ilk 5"
            rows={[...report.rows]
              .sort((a, b) => b.completed - a.completed)
              .slice(0, 5)
              .map((row) => ({ name: row.name, value: String(row.completed) }))}
          />
          {report.rows.map((row) => (
            <View key={row.staffId} style={{ gap: 5 }}>
              <Pressable
                accessibilityRole="button"
                accessibilityState={{ selected: selected === row.staffId }}
                disabled={busy}
                onPress={() => setSelected(row.staffId)}
                style={{
                  padding: 8,
                  backgroundColor:
                    selected === row.staffId ? palette.raised : palette.surface,
                }}
              >
                <Text>
                  {row.name}
                  {row.isActive ? "" : " (pasif)"} · {row.completed} tamamlanan
                  hizmet
                </Text>
              </Pressable>
              <Text>
                Güncel oran:{" "}
                {row.currentRate === null
                  ? "Tanımlı değil"
                  : "%" + (row.currentRate / 100).toFixed(2)}
              </Text>
              {row.totals.map((t) => (
                <View key={t.currency}>
                  <Text>
                    Kişisel hizmet cirosu ·{" "}
                    {money(t.completedServiceMinor, t.currency)}
                  </Text>
                  <Text>
                    Tahmini prim · {money(t.commissionPreviewMinor, t.currency)}{" "}
                    · Oransız hizmet: {t.withoutRate}
                  </Text>
                </View>
              ))}
              {row.posted.map((t) => (
                <View key={t.currency}>
                  <Text>
                    Ay içi kesinleşmiş hakediş:{" "}
                    {money(t.accruedMinor, t.currency)}
                  </Text>
                  <Text>
                    Ay içi ödenen: {money(t.paidMinor, t.currency)} · Dönem sonu
                    ödenmemiş: {money(t.unpaidMinor, t.currency)}
                  </Text>
                  <Text>
                    Brüt ürün adisyon değeri (komisyon değil):{" "}
                    {money(t.productMinor, t.currency)}
                  </Text>
                </View>
              ))}
            </View>
          ))}
          {member && (
            <Details
              key={member.staffId}
              {...props}
              staffId={member.staffId}
              staffName={member.name}
              active={member.isActive}
              canManage={report.canManage}
              onChanged={() => {
                setMessage(
                  "Personel kaydı değişti. Aylık toplamlar için raporu yeniden yükleyin.",
                );
              }}
            />
          )}
        </>
      )}
      <Text>
        Tahmini komisyon, kayıtlı hakediş ve gerçek ödeme ayrı kayıtlardır.
      </Text>
    </View>
  );
}
function Details({
  api,
  authScopeKey,
  businessId,
  busy,
  run,
  staffId,
  staffName,
  active,
  canManage,
  onChanged,
}: Props & {
  staffId: string;
  staffName: string;
  active: boolean;
  canManage: boolean;
  onChanged: () => void;
}) {
  const palette = useOrzellPalette();
  const scopeKey = JSON.stringify([authScopeKey, businessId, staffId]);
  const recovery = useSalesRecoveryAccess();
  const writable = canManage && recovery?.writable === true;
  const [history, setHistory] = useState<Awaited<
    ReturnType<typeof readEarnings>
  > | null>(null);
  const [draft, setDraft] = useState<StaffCommand | null>(null);
  const [uncertain, setUncertain] = useState<StaffCommand | null>(null);
  const [amount, setAmount] = useState("");
  const [rate, setRate] = useState("");
  const [reason, setReason] = useState("");
  const [payment, setPayment] = useState<Earning | null>(null);
  const [method, setMethod] = useState<"CASH" | "BANK_TRANSFER">("CASH");
  const [reference, setReference] = useState("");
  const [message, setMessage] = useState("");
  const epoch = useRef(0),
    locked = useRef(false);
  useEffect(() => {
    setHistory(null);
    setDraft(null);
    setPayment(null);
    setReference("");
    setAmount("");
    setRate("");
    setReason("");
    setMessage("");
    setUncertain(null);
    return () => {
      epoch.current++;
      locked.current = false;
    };
  }, [api, scopeKey]);
  async function load(more = false) {
    if (locked.current || (more && !history?.nextCursor)) return;
    locked.current = true;
    const current = ++epoch.current;
    if (!more) {
      setHistory(null);
      setDraft(null);
      setPayment(null);
    }
    try {
      const page = await readEarnings(
        api,
        businessId,
        staffId,
        more ? history!.nextCursor! : undefined,
      );
      if (current === epoch.current) {
        const seen = new Set(history?.items.map((e) => e.id) ?? []);
        if (
          more &&
          (page.currency !== history?.currency ||
            page.items.some((e) => seen.has(e.id)))
        )
          throw new Error("Hakediş listesi değişti. Yenileyin.");
        setHistory({
          ...page,
          items: more ? [...(history?.items ?? []), ...page.items] : page.items,
          candidates: more ? history!.candidates : page.candidates,
        });
      }
    } finally {
      if (current === epoch.current) locked.current = false;
    }
  }
  function prepare(kind: "rate" | "bonus" | "payment") {
    if (!writable || locked.current) return;
    try {
      if (kind === "payment") {
        if (
          history?.currency !== "TRY" ||
          !payment ||
          payment.currency !== "TRY" ||
          payment.payment ||
          !reference.trim() ||
          reference.trim().length > 128
        )
          throw new Error("Ödeme referansını kontrol edin.");
        setDraft({
          kind,
          earningId: payment.id,
          amountMinor: payment.amountMinor,
          method,
          reference: reference.trim().toUpperCase(),
        });
      } else {
        if (!active || !reason.trim() || reason.trim().length > 500)
          throw new Error("İşlem nedenini yazın.");
        if (kind === "rate") {
          const points = BigInt(tryMinor(rate));
          if (points > 10000n)
            throw new Error("Komisyon oranı %0–100 arasında olmalıdır.");
          setDraft({
            kind,
            basisPoints: Number(points),
            reason: reason.trim(),
            requestId: newKey(),
          });
        } else {
          if (history?.currency !== "TRY")
            throw new Error("Prim kaydı için TRY işletme bakiyesi gerekli.");
          setDraft({
            kind,
            amountMinor: tryMinor(amount, true),
            reason: reason.trim(),
            requestId: newKey(),
          });
        }
      }
      setMessage("");
    } catch (error) {
      setMessage(error instanceof Error ? error.message : "Geçersiz işlem.");
    }
  }
  async function confirm(command: StaffCommand) {
    if (locked.current || !writable) return;
    const requestId = "requestId" in command ? command.requestId : newKey();
    locked.current = true;
    const current = ++epoch.current;
    setUncertain(command);
    setDraft(null);
    setHistory(null);
    setPayment(null);
    setMessage("");
    try {
      await submitStaffRecovery(
        api,
        businessId,
        authScopeKey,
        staffId,
        requestId,
        command,
      );
      if (current === epoch.current) {
        setUncertain(null);
        setAmount("");
        setRate("");
        setReason("");
        setReference("");
        setMessage("Personel kaydı doğrulandı.");
        onChanged();
        // A failed follow-up read cannot undo the confirmed financial write.
        try {
          const page = await readEarnings(api, businessId, staffId);
          if (current === epoch.current) setHistory(page);
        } catch (error) {
          if (error instanceof ApiError && error.status === 401) throw error;
          if (current === epoch.current)
            setMessage(
              "Kayıt doğrulandı. Geçmiş yüklenemedi. İşlemi tekrarlamadan hakedişleri yenileyin.",
            );
        }
      }
    } catch (error) {
      if (error instanceof ApiError && error.status === 401) throw error;
      if (current === epoch.current) {
        recovery?.invalidate();
        setMessage(
          "Sunucudaki kurtarma kayıtlarını kontrol edin; fiziksel ödemeyi tekrar yapmayın.",
        );
        throw error;
      }
    } finally {
      if (current === epoch.current) locked.current = false;
    }
  }
  const link = (label: string, action: () => void) => (
    <Pressable
      accessibilityRole="button"
      disabled={busy}
      onPress={action}
      style={{ paddingVertical: 7 }}
    >
      <Text style={{ color: palette.lavender }}>{label}</Text>
    </Pressable>
  );
  const field = (
    label: string,
    value: string,
    change: (v: string) => void,
    maxLength: number,
    numeric = false,
  ) => (
    <TextInput
      accessibilityLabel={label}
      placeholder={label}
      value={value}
      onChangeText={change}
      maxLength={maxLength}
      editable={!busy}
      keyboardType={numeric ? "decimal-pad" : "default"}
      style={{
        color: palette.text,
        borderColor: palette.border,
        borderWidth: 1,
        padding: 8,
      }}
    />
  );
  const describe = (c: StaffCommand) =>
    c.kind === "rate"
      ? "Yeni komisyon oranı %" +
        (c.basisPoints / 100).toFixed(2) +
        " · " +
        c.reason
      : c.kind === "bonus"
        ? "Prim " + money(c.amountMinor, "TRY") + " · " + c.reason
        : c.kind === "commission"
          ? "Tamamlanan randevu için geçmiş geçerli orandan hakediş oluştur: " +
            c.appointmentId
          : "Personel ödemesi " +
            money(c.amountMinor, "TRY") +
            " · " +
            (c.method === "CASH" ? "Nakit" : "Havale") +
            " · " +
            c.reference;
  return (
    <View
      style={{
        gap: 8,
        borderWidth: 1,
        borderColor: palette.border,
        padding: 10,
      }}
    >
      <Text style={{ fontWeight: "600" }}>{staffName} · Hakediş geçmişi</Text>
      {link("Hakedişleri yenile", () => void run(() => load()))}
      {message ? <Text accessibilityRole="alert">{message}</Text> : null}
      {history && (
        <>
          {history.items.map((e) => (
            <View key={e.id} style={{ gap: 4 }}>
              <Text>
                {e.reason} · {money(e.amountMinor, e.currency)} ·{" "}
                {new Date(e.createdAt).toLocaleString("tr-TR")}
              </Text>
              <Text>
                {e.payment
                  ? "Ödendi · " +
                    (e.payment.method === "CASH" ? "Nakit" : "Havale") +
                    " · " +
                    e.payment.reference
                  : "Ödenmedi"}
              </Text>
              {writable &&
                !draft &&
                !uncertain &&
                history.currency === "TRY" &&
                !e.payment &&
                e.currency === "TRY" &&
                link("Ödeme kaydı hazırla", () => {
                  setPayment(e);
                  setReference("");
                })}
            </View>
          ))}
          {history.nextCursor &&
            link("Daha eski hakedişler", () => void run(() => load(true)))}
          {writable && !draft && !uncertain && (
            <>
              {history.candidates.map((c) => (
                <View key={c.id}>
                  <Text>
                    {c.label} ·{" "}
                    {new Date(c.completedAt).toLocaleString("tr-TR")}
                  </Text>
                  {link("Komisyon hakedişi hazırla", () => {
                    setPayment(null);
                    setDraft({ kind: "commission", appointmentId: c.id });
                  })}
                </View>
              ))}
              {active && (
                <>
                  {field("İşlem nedeni", reason, setReason, 500)}
                  {field("Komisyon oranı (%)", rate, setRate, 6, true)}
                  {link("Yeni oranı hazırla", () => prepare("rate"))}
                  {history.currency === "TRY" && (
                    <>
                      {field(
                        "Ek prim tutarı (TL)",
                        amount,
                        setAmount,
                        20,
                        true,
                      )}
                      {link("Ek prim kaydı hazırla", () => prepare("bonus"))}
                    </>
                  )}
                </>
              )}
              {payment && (
                <>
                  <Text>
                    Ödenecek hakediş: {money(payment.amountMinor, "TRY")}
                  </Text>
                  {(["CASH", "BANK_TRANSFER"] as const).map((m) => (
                    <Pressable
                      key={m}
                      accessibilityRole="button"
                      accessibilityState={{ selected: method === m }}
                      disabled={busy}
                      onPress={() => setMethod(m)}
                    >
                      <Text>
                        {method === m ? "✓ " : ""}
                        {m === "CASH" ? "Nakit" : "Havale"}
                      </Text>
                    </Pressable>
                  ))}
                  {field(
                    "Ödeme makbuzu / dekont referansı",
                    reference,
                    setReference,
                    128,
                  )}
                  {link("Ödemeyi hazırla", () => prepare("payment"))}
                </>
              )}
            </>
          )}
        </>
      )}
      {writable && draft && (
        <>
          <Text accessibilityRole="header" style={{ fontWeight: "600" }}>
            {staffName}
          </Text>
          <Text>{describe(draft)}</Text>
          {draft.kind === "bonus" && (
            <Text>Bu ek prim, hizmet komisyonundan ayrı kaydedilir.</Text>
          )}
          <Text>
            {draft.kind === "payment"
              ? "Yalnızca gerçekten yapılmış ödemeyi kaydedin. Bankaya talimat gönderilmez."
              : "Bu işlem kesinleşmiş finans kaydı veya ileriye dönük oran oluşturur."}
          </Text>
          {link("Onayla ve kaydet", () => void run(() => confirm(draft)))}
          {link("Vazgeç", () => setDraft(null))}
        </>
      )}
      {uncertain && (
        <>
          <Text>Sonucu belirsiz kayıt: {describe(uncertain)}</Text>
          <Text>
            Yeni işlem anahtarı üretmeden önce yukarıdaki kurtarma kayıtlarını
            kontrol edin.
          </Text>
        </>
      )}
    </View>
  );
}
