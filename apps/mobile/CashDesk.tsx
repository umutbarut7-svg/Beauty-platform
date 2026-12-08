import { useEffect, useRef, useState } from "react";
import { Pressable, TextInput, View } from "react-native";
import { formatMinorUnits, type MvpApiClient } from "@beauty-platform/types";
import { AppText as Text, palette } from "./ui";
import { readCashDesk, tryMinor, writeCashCommand, type CashSnapshot, type CashCommand } from "./financial-cash";
type Props = { api: MvpApiClient; authScopeKey: string; businessId: string; busy: boolean; run: (action: () => Promise<void>) => Promise<void> };
export function CashDesk(props: Props) {
  if (!props.authScopeKey.trim()) return null;
  return <Panel key={JSON.stringify([props.authScopeKey, props.businessId])} {...props} />;
}
function Panel({ api, businessId, busy, run }: Props) {
  const [data, setData] = useState<CashSnapshot | null>(null);
  const [amount, setAmount] = useState("");
  const [reason, setReason] = useState("");
  const [pending, setPending] = useState<CashCommand | null>(null);
  const [uncertain, setUncertain] = useState(false);
  const [message, setMessage] = useState("");
  const epoch = useRef(0), locked = useRef(false);
  useEffect(() => {
    setData(null); setPending(null); setAmount(""); setReason(""); setMessage(""); setUncertain(false);
    return () => { epoch.current++; locked.current = false; };
  }, [api]);
  async function refresh() {
    if (locked.current) return;
    locked.current = true; const current = ++epoch.current;
    setData(null); setPending(null); setMessage("");
    try {
      const value = await readCashDesk(api, businessId);
      if (current === epoch.current) { setData(value); setUncertain(false); setAmount(""); setReason(""); }
    } finally { if (current === epoch.current) locked.current = false; }
  }
  function prepare() {
    if (locked.current || !data || data.currency !== "TRY" || uncertain) return;
    try {
      const count = tryMinor(amount);
      if (data.current && BigInt(count) !== BigInt(data.current.expectedClosingMinor) && !reason.trim())
        throw new Error("Kasa farkı için açıklama yazın.");
      setPending(data.current ? { kind: "close", shiftId: data.current.id, countedMinor: count, varianceReason: reason.trim() } : { kind: "open", amountMinor: count });
      setMessage("");
    } catch (error) { setMessage(error instanceof Error ? error.message : "Tutar geçersiz."); }
  }
  async function confirm() {
    if (!pending || locked.current || uncertain) return;
    locked.current = true; const current = ++epoch.current;
    const command = pending;
    setPending(null); setData(null); setMessage(""); setUncertain(true);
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
      {data.movements.map(row => <Text key={row.id}>{row.direction === "IN" ? "Giriş" : "Çıkış"} · {row.amountMinor} alt birim · {row.reason}</Text>)}
      {data.currency !== "TRY" ? <Text>Bu para biriminde manuel kayıt henüz etkin değil.</Text> : !pending && !uncertain && <>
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
    <Text>Beklenen nakit sunucu kayıtlarından hesaplanır; fiziksel sayım yerine geçmez.</Text>
  </View>;
}
