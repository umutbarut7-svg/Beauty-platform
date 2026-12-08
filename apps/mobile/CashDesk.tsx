import { useEffect, useRef, useState } from "react";
import { Pressable, TextInput, View } from "react-native";
import { formatMinorUnits, type MvpApiClient } from "@beauty-platform/types";
import { AppText as Text, palette } from "./ui";
import { readCashDesk, tryMinor, writeCashCommand, readCashMovements, writeCashMovement, type CashMovementCommand, type CashSnapshot, type CashCommand } from "./financial-cash";
type Props = { api: MvpApiClient; authScopeKey: string; businessId: string; pendingStore: Map<string, CashMovementCommand>; busy: boolean; run: (action: () => Promise<void>) => Promise<void> };
export function CashDesk(props: Props) {
  if (!props.authScopeKey.trim()) return null;
  return <Panel key={JSON.stringify([props.authScopeKey, props.businessId])} {...props} />;
}
function Panel({ api, businessId, authScopeKey, pendingStore, busy, run }: Props) {
  const scopeKey = JSON.stringify([authScopeKey, businessId]);
  const [moveDirection, setMoveDirection] = useState<"IN" | "OUT">("IN");
  const [moveAmount, setMoveAmount] = useState("");
  const [moveReason, setMoveReason] = useState("");
  const [moveDraft, setMoveDraft] = useState<CashMovementCommand | null>(null);
  const [moveUncertain, setMoveUncertain] = useState<CashMovementCommand | null>(() => pendingStore.get(scopeKey) ?? null);
  const [history, setHistory] = useState<Awaited<ReturnType<typeof readCashMovements>> | null>(null);
  const [data, setData] = useState<CashSnapshot | null>(null);
  const [amount, setAmount] = useState("");
  const [reason, setReason] = useState("");
  const [pending, setPending] = useState<CashCommand | null>(null);
  const [uncertain, setUncertain] = useState(false);
  const [message, setMessage] = useState("");
  const epoch = useRef(0), locked = useRef(false);
  useEffect(() => {
    setData(null); setPending(null); setAmount(""); setReason(""); setMessage(""); setUncertain(false);
    setMoveDraft(null); setMoveAmount(""); setMoveReason(""); setHistory(null);
    setMoveUncertain(pendingStore.get(scopeKey) ?? null);
    return () => { epoch.current++; locked.current = false; };
  }, [api, pendingStore, scopeKey]);
  async function refresh() {
    if (locked.current) return;
    locked.current = true; const current = ++epoch.current;
    setData(null); setPending(null); setMoveDraft(null); setHistory(null); setMessage("");
    try {
      const value = await readCashDesk(api, businessId);
      if (current === epoch.current) { setData(value); setUncertain(false); setAmount(""); setReason(""); }
    } finally { if (current === epoch.current) locked.current = false; }
  }
  function prepare() {
    if (locked.current || !data || data.currency !== "TRY" || uncertain || pendingStore.has(scopeKey) || moveDraft) return;
    try {
      const count = tryMinor(amount);
      if (data.current && BigInt(count) !== BigInt(data.current.expectedClosingMinor) && !reason.trim())
        throw new Error("Kasa farkı için açıklama yazın.");
      setPending(data.current ? { kind: "close", shiftId: data.current.id, countedMinor: count, varianceReason: reason.trim() } : { kind: "open", amountMinor: count });
      setMessage("");
    } catch (error) { setMessage(error instanceof Error ? error.message : "Tutar geçersiz."); }
  }
  async function confirm() {
    if (!pending || locked.current || uncertain || pendingStore.has(scopeKey)) return;
    locked.current = true; const current = ++epoch.current;
    const command = pending;
    setPending(null); setData(null); setHistory(null); setMessage(""); setUncertain(true);
    try {
      await writeCashCommand(api, businessId, command);
      const value = await readCashDesk(api, businessId);
      if (current === epoch.current) {
        setData(value); setUncertain(false); setAmount(""); setReason("");
        setMessage("Kayıt yanıtı alındı ve kasa durumu yenilendi.");
      }
    } catch (error) {
      if (current === epoch.current) {
        setMessage("İşlemin sonucu kesinleşmedi. Tekrar göndermeden önce kasa durumunu yenileyip kontrol edin.");
        throw error;
      }
    } finally { if (current === epoch.current) locked.current = false; }
  }
  async function loadHistory() {
    const selected = data?.current ?? data?.lastClosed;
    if (!selected || locked.current || (history && !history.nextCursor)) return;
    locked.current = true; const current = ++epoch.current;
    try {
      const page = await readCashMovements(api, businessId, selected.id, selected.currency, history?.nextCursor ?? undefined);
      if (current === epoch.current) {
        const seen = new Set(history?.items.map(row => row.id) ?? []);
        setHistory({ items: [...(history?.items ?? []), ...page.items.filter(row => !seen.has(row.id))], nextCursor: page.nextCursor });
      }
    } finally { if (current === epoch.current) locked.current = false; }
  }
  function prepareMovement() {
    if (!data?.current || data.current.currency !== "TRY" || locked.current || pending || uncertain || pendingStore.has(scopeKey)) return;
    try {
      const amountMinor = tryMinor(moveAmount, true), reason = moveReason.trim();
      if (!reason || reason.length > 500) throw new Error("Kasa hareketinin nedenini yazın.");
      if (moveDirection === "OUT" && BigInt(amountMinor) > BigInt(data.current.expectedClosingMinor))
        throw new Error("Çıkış beklenen kasa nakdini aşamaz.");
      setMoveDraft({ shiftId: data.current.id, direction: moveDirection, amountMinor, reason, requestId: "drawer-" + Date.now() + "-" + Math.random().toString(36).slice(2) });
      setMessage("");
    } catch (error) { setMessage(error instanceof Error ? error.message : "Geçersiz kasa hareketi."); }
  }
  async function confirmMovement(command: CashMovementCommand) {
    if (locked.current || pending || uncertain) return;
    const existing = pendingStore.get(scopeKey);
    if (existing && JSON.stringify(existing) !== JSON.stringify(command)) return;
    locked.current = true; const current = ++epoch.current;
    pendingStore.set(scopeKey, command);
    setMoveDraft(null); setMoveUncertain(command); setData(null); setHistory(null); setMessage("");
    try {
      await writeCashMovement(api, businessId, command);
      pendingStore.delete(scopeKey);
      if (current === epoch.current) {
        setMoveUncertain(null); setMoveAmount(""); setMoveReason(""); setMessage("Kasa hareketi kaydedildi.");
        const next = await readCashDesk(api, businessId);
        if (current === epoch.current) setData(next);
      }
    } catch (error) {
      if (current === epoch.current) {
        setMessage(pendingStore.has(scopeKey) ? "Sonuç belirsiz. Yeni kayıt yerine aynı işlem anahtarıyla doğrulayın." : "Kayıt alındı; kasa durumunu yeniden yükleyin.");
        throw error;
      }
    } finally { if (current === epoch.current) locked.current = false; }
  }
  const link = (label: string, onPress: () => void, disabled = busy) =>
    <Pressable accessibilityRole="button" disabled={disabled} onPress={onPress}
      style={{ paddingVertical: 8 }}><Text style={{ color: palette.lavender }}>{label}</Text></Pressable>;
  return <View style={{ gap: 10 }}>
    <Text style={{ fontSize: 18, fontWeight: "600" }}>Kasa yönetimi</Text>
    {link("Kasa durumunu yenile", () => void run(refresh))}
    {message ? <Text accessibilityRole="alert">{message}</Text> : null}
    {data && <>
      <Text>{data.current ? "Kasa açık" : "Açık kasa yok"}</Text>
      {data.current && <>
        <Text>Açılış nakdi: {formatMinorUnits(data.current.openingMinor, data.current.currency)}</Text>
        <Text>Beklenen nakit: {formatMinorUnits(data.current.expectedClosingMinor, data.current.currency)}</Text>
      </>}
      {data.lastClosed && <>
        <Text>Son kapanış · Fiziksel sayım: {formatMinorUnits(data.lastClosed.countedClosingMinor ?? undefined, data.lastClosed.currency)}</Text>
        <Text>Kapanış farkı: {formatMinorUnits(data.lastClosed.closingVarianceMinor ?? undefined, data.lastClosed.currency)}</Text>
      </>}
      <Text>Son kasa giriş / çıkış kayıtları</Text>
      {(history?.items ?? data.movements).map(row => <Text key={row.id}>{row.direction === "IN" ? "Giriş" : "Çıkış"} · {(data.current ?? data.lastClosed)?.currency === "TRY" ? formatMinorUnits(row.amountMinor, "TRY") : row.amountMinor + " alt birim"} · {row.reason} · {new Date(row.createdAt).toLocaleString("tr-TR")}</Text>)}
      {(data.current || data.lastClosed) && (!history || history.nextCursor) && link(history ? "Daha eski hareketler" : "Hareket geçmişini yükle", () => void run(loadHistory))}
      {history && !history.nextCursor && <Text>Bu vardiyanın hareket geçmişinin sonu.</Text>}
      {data.current?.currency === "TRY" && !pending && !uncertain && !moveUncertain && !moveDraft && <>
        <Text style={{ fontWeight: "600" }}>Kasa giriş / çıkış kaydı</Text>
        <Text>Yalnızca satış ve iade dışındaki fiziksel nakit hareketlerini kaydedin.</Text>
        <View style={{ flexDirection: "row", gap: 12 }}>
          {(["IN", "OUT"] as const).map(direction => <Pressable key={direction} accessibilityRole="button" accessibilityState={{ selected: moveDirection === direction }} disabled={busy} onPress={() => setMoveDirection(direction)} style={{ padding: 8, backgroundColor: moveDirection === direction ? palette.primary : palette.surface }}><Text>{direction === "IN" ? "Nakit giriş" : "Nakit çıkış"}</Text></Pressable>)}
        </View>
        <TextInput accessibilityLabel="Kasa hareketi tutarı" placeholder="Tutar (TL)" value={moveAmount} onChangeText={setMoveAmount} editable={!busy} keyboardType="decimal-pad" maxLength={20} style={{ color: palette.text, borderWidth: 1, borderColor: palette.border, padding: 10 }} />
        <TextInput accessibilityLabel="Kasa hareketi nedeni" placeholder="Hareket nedeni" value={moveReason} onChangeText={setMoveReason} editable={!busy} maxLength={500} style={{ color: palette.text, borderWidth: 1, borderColor: palette.border, padding: 10 }} />
        {link("Hareketi hazırla", prepareMovement)}
      </>}
      {moveDraft && <>
        <Text>{moveDraft.direction === "IN" ? "Giriş" : "Çıkış"} · {formatMinorUnits(moveDraft.amountMinor, "TRY")} · {moveDraft.reason}</Text>
        {link("Kasa hareketini onayla", () => void run(() => confirmMovement(moveDraft)))}
        {link("Vazgeç", () => setMoveDraft(null))}
      </>}
      {data.currency !== "TRY" ? <Text>Bu para biriminde manuel kayıt henüz etkin değil.</Text> : !pending && !uncertain && !moveUncertain && !moveDraft && <>
        <TextInput accessibilityLabel={data.current ? "Fiziksel sayım TL" : "Açılış nakdi TL"} placeholder={data.current ? "Fiziksel sayım (TL)" : "Açılış nakdi (TL)"} value={amount} onChangeText={setAmount} editable={!busy} keyboardType="decimal-pad" maxLength={20} style={{ color: palette.text, borderColor: palette.border, borderWidth: 1, padding: 10 }} />
        {data.current && <TextInput accessibilityLabel="Kasa farkı açıklaması" placeholder="Kasa farkı açıklaması (varsa)" value={reason} onChangeText={setReason} editable={!busy} maxLength={500} style={{ color: palette.text, borderColor: palette.border, borderWidth: 1, padding: 10 }} />}
        {link(data.current ? "Kapanışı hazırla" : "Açılışı hazırla", prepare)}
      </>}
      {pending && <>
        <Text>{pending.kind === "open" ? "Açılış nakdi" : "Fiziksel kapanış sayımı"}: {formatMinorUnits(pending.kind === "open" ? pending.amountMinor : pending.countedMinor, "TRY")}</Text>
        {pending.kind === "close" && pending.varianceReason ? <Text>Açıklama: {pending.varianceReason}</Text> : null}
        <Text>Bu işlem işletmenin kasa kaydını değiştirir. Tutarı kontrol edin.</Text>
        {link("Onayla ve kaydet", () => void run(confirm))}
        {link("Vazgeç", () => setPending(null))}
      </>}
    </>}
    {moveUncertain && <>
      <Text>Sonucu belirsiz kasa hareketi: {moveUncertain.direction === "IN" ? "Giriş" : "Çıkış"} · {formatMinorUnits(moveUncertain.amountMinor, "TRY")}</Text>
      {link("Aynı hareket kaydını doğrula", () => void run(() => confirmMovement(moveUncertain)))}
    </>}
    <Text>Beklenen nakit sunucu kayıtlarından hesaplanır; fiziksel sayım yerine geçmez.</Text>
  </View>;
}
