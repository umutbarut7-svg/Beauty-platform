import { useEffect, useRef, useState } from "react";
import { Pressable, TextInput, View } from "react-native";
import {
  ApiError,
  formatMinorUnits,
  financialCash,
  type MvpApiClient,
} from "@beauty-platform/types";
import { AppText as Text, useOrzellPalette } from "./ui";
import {
  readCashDesk,
  tryMinor,
  readCashMovements,
  type CashSnapshot,
} from "./financial-cash";
import {
  readCashRecovery,
  prepareRecovery,
  executeRecovery,
  cancelRecovery,
  type Recovery,
  type RecoveryCommand,
} from "./cash-recovery";
import { StudioIcon } from "./StudioIcon";
function closingPreview(input: string, expected: string) {
  if (!input.trim()) return null;
  try {
    const delta = BigInt(tryMinor(input)) - BigInt(expected);
    if (delta === 0n) return "Sayım beklenen nakitle eşleşiyor.";
    return (
      (delta < 0n ? "Kasa açığı" : "Kasa fazlası") +
      " · " +
      money((delta < 0n ? -delta : delta).toString(), "TRY") +
      " · Açıklama gerekli"
    );
  } catch {
    return "Tutarı 125,50 biçiminde yazın.";
  }
}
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
export function CashDesk(props: Props) {
  if (!props.authScopeKey.trim()) return null;
  return (
    <Panel
      key={JSON.stringify([props.authScopeKey, props.businessId])}
      {...props}
    />
  );
}
function Panel({ api, businessId, authScopeKey, busy, run }: Props) {
  const palette = useOrzellPalette();
  const [data, setData] = useState<CashSnapshot | null>(null);
  const [history, setHistory] = useState<Awaited<
    ReturnType<typeof readCashMovements>
  > | null>(null);
  const [recovery, setRecovery] = useState<Recovery | null>(null);
  const [completed, setCompleted] = useState<Recovery[]>([]);
  const [checked, setChecked] = useState(false);
  const [otherPending, setOtherPending] = useState(false);
  const [draft, setDraft] = useState<{
    requestId: string;
    command: RecoveryCommand;
  } | null>(null);
  const [amount, setAmount] = useState(""),
    [reason, setReason] = useState("");
  const [moveAmount, setMoveAmount] = useState(""),
    [moveReason, setMoveReason] = useState("");
  const [direction, setDirection] = useState<"IN" | "OUT">("IN");
  const [message, setMessage] = useState("");
  const epoch = useRef(0),
    locked = useRef(false);
  useEffect(() => {
    setChecked(false);
    setData(null);
    setRecovery(null);
    setCompleted([]);
    setDraft(null);
    setHistory(null);
    setMessage("");
    return () => {
      epoch.current++;
      locked.current = false;
    };
  }, [api]);
  async function reload(current: number) {
    const snapshot = await readCashDesk(api, businessId);
    if (current !== epoch.current) return;
    setData(snapshot);
    // Read-only operators can see the cash desk but cannot inspect or resume
    // another operator's pending mutation. A failed journal read blocks writes.
    const journal = await readCashRecovery(api, businessId, authScopeKey);
    if (current !== epoch.current) return;
    setRecovery(journal.pending);
    setCompleted(journal.completed);
    setOtherPending(journal.blockedByOtherDomain);
    setChecked(true);
    setAmount("");
    setReason("");
    setMoveAmount("");
    setMoveReason("");
  }
  async function refresh() {
    if (locked.current) return;
    locked.current = true;
    const current = ++epoch.current;
    setChecked(false);
    setDraft(null);
    setRecovery(null);
    setCompleted([]);
    setHistory(null);
    setData(null);
    setMessage("");
    try {
      await reload(current);
    } catch (error) {
      if (current === epoch.current) {
        setMessage("Kurtarma durumu doğrulanamadı. Yazma işlemleri kapalı.");
        throw error;
      }
    } finally {
      if (current === epoch.current) locked.current = false;
    }
  }
  function prepare(movement: boolean) {
    if (
      !checked ||
      otherPending ||
      !data ||
      data.currency !== "TRY" ||
      recovery ||
      locked.current ||
      draft
    )
      return;
    try {
      let command: RecoveryCommand;
      if (movement) {
        if (!data.current) throw new Error("Açık kasa gerekli.");
        const value = tryMinor(moveAmount, true),
          why = moveReason.trim();
        if (!why || why.length > 500)
          throw new Error("Kasa hareketinin nedenini yazın.");
        if (
          direction === "OUT" &&
          BigInt(value) > BigInt(data.current.expectedClosingMinor)
        )
          throw new Error("Çıkış beklenen nakdi aşamaz.");
        command = {
          kind: "movement",
          shiftId: data.current.id,
          direction,
          amountMinor: value,
          reason: why,
        };
      } else {
        const count = tryMinor(amount),
          why = reason.trim();
        if (
          data.current &&
          BigInt(count) !== BigInt(data.current.expectedClosingMinor) &&
          !why
        )
          throw new Error("Kasa farkı için açıklama yazın.");
        command = data.current
          ? {
              kind: "close",
              shiftId: data.current.id,
              countedMinor: count,
              varianceReason: why,
            }
          : {
              kind: "open",
              amountMinor: count,
              lastClosedId: data.lastClosed?.id ?? null,
            };
      }
      setDraft({
        requestId:
          "cash-" + Date.now() + "-" + Math.random().toString(36).slice(2),
        command,
      });
      setMessage("");
    } catch (error) {
      setMessage(
        error instanceof Error ? error.message : "Geçersiz kasa işlemi.",
      );
    }
  }
  async function act(action: "confirm" | "resume" | "cancel") {
    if (
      locked.current ||
      !checked ||
      otherPending ||
      (action === "confirm" ? !draft || recovery : !recovery)
    )
      return;
    locked.current = true;
    const current = ++epoch.current;
    setChecked(false);
    setHistory(null);
    setMessage("");
    try {
      if (action === "confirm" && draft) {
        const row = await prepareRecovery(
          api,
          businessId,
          authScopeKey,
          draft.requestId,
          draft.command,
        );
        if (current !== epoch.current) return;
        setRecovery(row);
        setDraft(null);
        if (row.status !== "COMPLETED")
          await executeRecovery(api, businessId, authScopeKey, row);
      } else if (recovery) {
        if (action === "cancel")
          await cancelRecovery(api, businessId, authScopeKey, recovery);
        else await executeRecovery(api, businessId, authScopeKey, recovery);
      }
      if (current !== epoch.current) return;
      setRecovery(null);
      setData(null);
      const verified =
        action === "cancel"
          ? "Gönderilmemiş işlem iptal edildi."
          : "Kasa işlemi doğrulandı.";
      try {
        await reload(current);
        if (current === epoch.current) setMessage(verified);
      } catch (error) {
        if (error instanceof ApiError && error.status === 401) throw error;
        if (current !== epoch.current) return;
        setData(null);
        setChecked(false);
        setMessage(
          verified +
            " Güncel kasa okunamadı. İşlemi tekrarlamadan kasayı yenileyin.",
        );
      }
    } catch (error) {
      if (error instanceof ApiError && error.status === 401) throw error;
      if (current === epoch.current) {
        setDraft(null);
        setRecovery(null);
        setMessage(
          "Sonuç belirsiz veya işlem reddedildi. Yeni kayıt açmadan önce sunucudaki bekleyen işlemi yükleyin. Aynı fiziksel hareketi tekrarlamayın.",
        );
        throw error;
      }
    } finally {
      if (current === epoch.current) locked.current = false;
    }
  }
  async function loadHistory() {
    const selected = data?.current ?? data?.lastClosed;
    if (!selected || locked.current || (history && !history.nextCursor)) return;
    locked.current = true;
    const current = ++epoch.current;
    try {
      const page = await readCashMovements(
        api,
        businessId,
        selected.id,
        selected.currency,
        history?.nextCursor ?? undefined,
      );
      if (current === epoch.current) {
        const seen = new Set(history?.items.map((row) => row.id) ?? []);
        setHistory({
          items: [
            ...(history?.items ?? []),
            ...page.items.filter((row) => !seen.has(row.id)),
          ],
          nextCursor: page.nextCursor,
        });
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
      style={{ paddingVertical: 8, minHeight: 48, justifyContent: "center" }}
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
      placeholderTextColor={palette.muted}
      value={value}
      onChangeText={change}
      maxLength={maxLength}
      editable={!busy}
      keyboardType={numeric ? "decimal-pad" : "default"}
      style={{
        color: palette.text,
        borderColor: palette.border,
        borderWidth: 1,
        borderRadius: 12,
        minHeight: 46,
        backgroundColor: palette.field,
        padding: 12,
      }}
    />
  );
  const preview =
    data?.current && data.currency === "TRY"
      ? closingPreview(amount, data.current.expectedClosingMinor)
      : financialCash.openingCountReview(data, amount);
  const describe = (c: RecoveryCommand) =>
    c.kind === "open"
      ? "Kasa açılışı · " + money(c.amountMinor, "TRY")
      : c.kind === "close"
        ? "Kasa kapanış sayımı · " +
          money(c.countedMinor, "TRY") +
          " · " +
          c.varianceReason
        : (c.direction === "IN" ? "Nakit giriş" : "Nakit çıkış") +
          " · " +
          money(c.amountMinor, "TRY") +
          " · " +
          c.reason;
  return (
    <View style={{ gap: 10 }}>
      <Text style={{ fontSize: 18, fontWeight: "600" }}>Kasa yönetimi</Text>
      {link("Kasa ve bekleyen işlem durumunu yenile", () => void run(refresh))}
      {message ? <Text accessibilityRole="alert">{message}</Text> : null}
      {!checked && (
        <Text>
          Yeni kayıt için önce bekleyen kasa işlemlerini kontrol edin.
        </Text>
      )}
      {data && (
        <>
          <View
            style={{
              padding: 16,
              gap: 9,
              borderWidth: 1,
              borderColor: palette.border,
              borderRadius: 18,
              backgroundColor: palette.raised,
            }}
          >
            <View
              style={{ flexDirection: "row", alignItems: "center", gap: 8 }}
            >
              <StudioIcon name="insights" size={18} />
              <Text style={{ color: palette.lavender, fontWeight: "600" }}>
                {data.current ? "Kasa açık" : "Açık kasa yok"}
              </Text>
            </View>
            {data.current && (
              <>
                <Text style={{ color: palette.muted, fontSize: 13 }}>
                  Beklenen nakit
                </Text>
                <Text style={{ fontSize: 25, fontWeight: "700" }}>
                  {money(
                    data.current.expectedClosingMinor,
                    data.current.currency,
                  )}
                </Text>
                <Text>
                  Açılış nakdi:{" "}
                  {money(data.current.openingMinor, data.current.currency)}
                </Text>
              </>
            )}
          </View>
          {data.lastClosed && (
            <>
              <Text>
                Son kapanış sayımı:{" "}
                {money(
                  data.lastClosed.countedClosingMinor ?? "0",
                  data.lastClosed.currency,
                )}
              </Text>
              <Text>
                Kapanış farkı:{" "}
                {money(
                  data.lastClosed.closingVarianceMinor ?? "0",
                  data.lastClosed.currency,
                )}
              </Text>
            </>
          )}
          <Text>Son kasa hareketleri</Text>
          {!(history?.items ?? data.movements).length && (
            <Text style={{ fontSize: 13, color: palette.muted }}>
              Gösterilecek hareket yok.
            </Text>
          )}
          {(history?.items ?? data.movements).map((row) => (
            <Text key={row.id}>
              {row.direction === "IN" ? "Giriş" : "Çıkış"} ·{" "}
              {money(
                row.amountMinor,
                (data.current ?? data.lastClosed)?.currency ?? data.currency,
              )}{" "}
              · {row.reason} · {new Date(row.createdAt).toLocaleString("tr-TR")}
            </Text>
          ))}
          {(data.current || data.lastClosed) &&
            (!history || history.nextCursor) &&
            link(
              history ? "Daha eski hareketler" : "Hareket geçmişini yükle",
              () => void run(loadHistory),
            )}
          {history && !history.nextCursor && (
            <Text>Vardiya geçmişinin sonu.</Text>
          )}
          {checked && otherPending && (
            <Text>
              Bekleyen satış işlemini satış / tahsilat ekranından çözün.
            </Text>
          )}
          {checked &&
            !otherPending &&
            !recovery &&
            !draft &&
            data.currency === "TRY" && (
              <>
                {data.current && (
                  <>
                    <Text style={{ fontWeight: "600" }}>
                      Satış ve iade dışı nakit hareketi
                    </Text>
                    <View style={{ flexDirection: "row", gap: 8 }}>
                      {(["IN", "OUT"] as const).map((v) => (
                        <Pressable
                          key={v}
                          accessibilityRole="button"
                          accessibilityState={{ selected: direction === v }}
                          disabled={busy}
                          onPress={() => setDirection(v)}
                          style={{
                            flex: 1,
                            minHeight: 46,
                            alignItems: "center",
                            justifyContent: "center",
                            borderRadius: 12,
                            borderWidth: 1,
                            borderColor:
                              direction === v
                                ? palette.lavender
                                : palette.border,
                            backgroundColor:
                              direction === v ? palette.raised : palette.field,
                          }}
                        >
                          <Text>
                            {direction === v ? "✓ " : ""}
                            {v === "IN" ? "Giriş" : "Çıkış"}
                          </Text>
                        </Pressable>
                      ))}
                    </View>
                    {field(
                      "Kasa hareketi tutarı (TL)",
                      moveAmount,
                      setMoveAmount,
                      20,
                      true,
                    )}
                    {field("Hareket nedeni", moveReason, setMoveReason, 500)}
                    {link("Hareketi hazırla", () => prepare(true))}
                  </>
                )}
                <Text style={{ fontWeight: "600" }}>
                  {data.current
                    ? "Gün sonu · Fiziksel sayım (TL)"
                    : "Açılış nakdi (TL)"}
                </Text>
                {field(
                  data.current ? "Fiziksel sayım (TL)" : "Açılış nakdi (TL)",
                  amount,
                  setAmount,
                  20,
                  true,
                )}
                {preview && (
                  <View
                    style={{
                      backgroundColor: palette.raised,
                      padding: 12,
                      borderRadius: 12,
                      gap: 5,
                    }}
                  >
                    <Text style={{ color: palette.lavender, fontSize: 13 }}>
                      Sayım önizlemesi · Henüz kaydedilmedi
                    </Text>
                    <Text
                      accessibilityLiveRegion="polite"
                      style={{ fontWeight: "600" }}
                    >
                      {preview}
                    </Text>
                  </View>
                )}
                {data.current &&
                  field("Kasa farkı açıklaması", reason, setReason, 500)}
                {link(
                  data.current ? "Kapanışı hazırla" : "Açılışı hazırla",
                  () => prepare(false),
                )}
              </>
            )}
          {data.currency !== "TRY" && (
            <Text>Bu para biriminde manuel kayıt henüz etkin değil.</Text>
          )}
        </>
      )}
      {draft && checked && (
        <>
          <Text>{describe(draft.command)}</Text>
          {draft.command.kind !== "movement" && preview && (
            <Text accessibilityLiveRegion="polite">{preview}</Text>
          )}
          <Text>Tutarı ve gerçekleşen fiziksel işlemi kontrol edin.</Text>
          {link("Onayla ve kaydet", () => void run(() => act("confirm")))}
          {link("Vazgeç", () => setDraft(null))}
        </>
      )}
      {recovery && checked && (
        <>
          <Text>Sunucuda bekleyen işlem: {describe(recovery.command)}</Text>
          <Text>
            {recovery.status === "DISPATCHED"
              ? "İşlem daha önce gönderilmiş olabilir. Fiziksel işlemi tekrar yapmayın."
              : "İşlem kaydı hazırlandı, henüz gönderilmedi."}
          </Text>
          {recovery.status === "PREPARED" &&
          recovery.command.kind === "open" &&
          recovery.command.lastClosedId !== undefined &&
          (!data ||
            data.current ||
            (data.lastClosed?.id ?? null) !== recovery.command.lastClosedId) ? (
            <Text accessibilityRole="alert">
              Kasa durumu değişti. Gönderilmemiş açılışı iptal edin ve nakdi
              yeniden sayın.
            </Text>
          ) : (
            link(
              "Aynı işlemi doğrula / tamamla",
              () => void run(() => act("resume")),
            )
          )}
          {recovery.status === "PREPARED" &&
            link(
              "Gönderilmemiş kaydı iptal et",
              () => void run(() => act("cancel")),
            )}
        </>
      )}
      {checked && completed.length > 0 && (
        <>
          <Text style={{ fontWeight: "600" }}>
            Son tamamlanan kurtarma kayıtlarınız
          </Text>
          <Text>
            Bağlantı kesildiyse önce bu kayıtları kontrol edin. Tamamlanmış
            işlemi yeniden yapmayın.
          </Text>
          {completed.map((row) => (
            <Text key={row.id}>
              {describe(row.command)} · Tamamlandı · İstek: {row.requestId}
            </Text>
          ))}
        </>
      )}
      <Text>
        Beklenen nakit sunucu kayıtlarından hesaplanır; fiziksel sayım yerine
        geçmez.
      </Text>
    </View>
  );
}
