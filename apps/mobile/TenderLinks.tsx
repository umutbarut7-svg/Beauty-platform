import { useEffect, useRef, useState } from "react";
import { Pressable, TextInput, View } from "react-native";
import { formatMinorUnits, type MvpApiClient } from "@beauty-platform/types";
import { AppText as Text, useOrzellPalette } from "./ui";
import { tryMinor } from "./financial-cash";
import {
  readTenderLinks,
  createTenderLink,
  revokeTenderLink,
  type Scope,
  type LinkInput,
  type TenderItem,
  type TenderLink,
} from "./tender-links";
type Props = {
  api: MvpApiClient;
  authScopeKey: string;
  businessId: string;
  busy: boolean;
  run: (action: () => Promise<void>) => Promise<void>;
};
const money = (v: string) => formatMinorUnits(v, "TRY");
export function TenderLinks(props: Props) {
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
  const [day, setDay] = useState(""),
    [method, setMethod] = useState<Scope["method"]>("POS");
  const [scope, setScope] = useState<Scope | null>(null);
  const [page, setPage] = useState<Awaited<
    ReturnType<typeof readTenderLinks>
  > | null>(null);
  const [selected, setSelected] = useState<TenderItem | null>(null);
  const [alias, setAlias] = useState(""),
    [reference, setReference] = useState(""),
    [amount, setAmount] = useState("");
  const [type, setType] = useState<LinkInput["type"]>("CHARGE");
  const [draft, setDraft] = useState<LinkInput | null>(null),
    [revoking, setRevoking] = useState<TenderLink | null>(null);
  const [message, setMessage] = useState("");
  const epoch = useRef(0),
    locked = useRef(false);
  function clearSelection() {
    setSelected(null);
    setAlias("");
    setReference("");
    setAmount("");
    setDraft(null);
    setRevoking(null);
  }
  useEffect(() => {
    setScope(null);
    setPage(null);
    clearSelection();
    setMessage("");
    return () => {
      epoch.current++;
      locked.current = false;
    };
  }, [api]);
  async function load(more = false) {
    if (locked.current || (more && (!scope || !page?.nextCursor))) return;
    const currentScope = more ? scope! : { day: day.trim(), method };
    locked.current = true;
    const current = ++epoch.current;
    clearSelection();
    setMessage("");
    if (!more) {
      setPage(null);
      setScope(null);
    }
    try {
      const next = await readTenderLinks(
        api,
        businessId,
        currentScope,
        more ? page!.nextCursor! : undefined,
      );
      if (current === epoch.current) {
        const seen = new Set(page?.items.map((e) => e.id) ?? []);
        setScope(currentScope);
        setPage({
          ...next,
          items: more
            ? [
                ...(page?.items ?? []),
                ...next.items.filter((e) => !seen.has(e.id)),
              ]
            : next.items,
        });
      }
    } catch (error) {
      if (current === epoch.current) {
        setMessage("İşlem listesi okunamadı. Yeni bağlantı kaydedilmedi.");
        throw error;
      }
    } finally {
      if (current === epoch.current) locked.current = false;
    }
  }
  function prepare() {
    if (!scope || !selected || selected.link || locked.current) return;
    try {
      const value = tryMinor(amount, true);
      if (value !== selected.amountMinor || type !== selected.type)
        throw new Error(
          "Ekstre tutarı ve işlem türü ORZELL kaydıyla eşleşmiyor.",
        );
      const sourceAlias = alias.trim().toUpperCase(),
        ref = reference.trim().toUpperCase();
      if (
        !/^[A-Z0-9_-]{3,64}$/.test(sourceAlias) ||
        !/^[A-Z0-9_-]{3,64}$/.test(ref)
      )
        throw new Error("Kaynak kodu ve işlem referansını kontrol edin.");
      setDraft({
        ...scope,
        ledgerEntryId: selected.id,
        type,
        amountMinor: value,
        sourceAlias,
        reference: ref,
        requestId:
          "tender-" + Date.now() + "-" + Math.random().toString(36).slice(2),
      });
      setMessage("");
    } catch (error) {
      setMessage(
        error instanceof Error ? error.message : "Ekstre bilgisi geçersiz.",
      );
    }
  }
  async function confirm() {
    if (locked.current || !scope || (!draft && !revoking)) return;
    const currentScope = scope,
      input = draft,
      link = revoking;
    locked.current = true;
    const current = ++epoch.current;
    clearSelection();
    setPage(null);
    setMessage("");
    try {
      if (input) await createTenderLink(api, businessId, input);
      else if (link) await revokeTenderLink(api, businessId, link);
      if (current === epoch.current) {
        setMessage(
          input
            ? "Manuel bağlantı kaydedildi. Banka doğrulaması değildir."
            : "Bağlantı iptal edildi; finans kaydı değiştirilmedi.",
        );
        const next = await readTenderLinks(api, businessId, currentScope);
        if (current === epoch.current) setPage(next);
      }
    } catch (error) {
      if (current === epoch.current) {
        setMessage(
          "Sonuç doğrulanamadı. Yeni bağlantı oluşturmadan önce listeyi yenileyin.",
        );
        throw error;
      }
    } finally {
      if (current === epoch.current) locked.current = false;
    }
  }
  const link = (label: string, fn: () => void) => (
    <Pressable
      accessibilityRole="button"
      disabled={busy}
      onPress={fn}
      style={{ paddingVertical: 8 }}
    >
      <Text style={{ color: palette.lavender }}>{label}</Text>
    </Pressable>
  );
  const field = (
    label: string,
    value: string,
    onChangeText: (v: string) => void,
    maxLength: number,
    numeric = false,
  ) => (
    <TextInput
      accessibilityLabel={label}
      placeholder={label}
      value={value}
      onChangeText={onChangeText}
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
  function changeScope(fn: () => void) {
    if (locked.current) return;
    fn();
    setPage(null);
    setScope(null);
    clearSelection();
    setMessage("");
  }
  return (
    <View style={{ gap: 8 }}>
      <Text style={{ fontSize: 18, fontWeight: "600" }}>
        İşlem bazında banka / POS mutabakatı
      </Text>
      <Text>
        Ekstredeki tekil brüt tahsilat veya iadeyi ilgili ORZELL kaydıyla elle
        bağlayın. Banka kaynağı doğrulanmaz; finansal hareket oluşturulmaz.
      </Text>
      {field(
        "İşlem günü (YYYY-AA-GG)",
        day,
        (v) => changeScope(() => setDay(v)),
        10,
      )}
      {(["POS", "BANK_TRANSFER"] as const).map((v) => (
        <Pressable
          key={v}
          accessibilityRole="button"
          accessibilityState={{ selected: method === v }}
          disabled={busy}
          onPress={() => changeScope(() => setMethod(v))}
        >
          <Text>
            {method === v ? "✓ " : ""}
            {v === "POS" ? "POS" : "Havale"}
          </Text>
        </Pressable>
      ))}
      {link("Günün kayıtlarını yükle", () => void run(() => load()))}
      {message ? <Text accessibilityRole="alert">{message}</Text> : null}
      {page && !page.items.length && (
        <Text>Bu gün ve ödeme yöntemi için ORZELL kaydı yok.</Text>
      )}
      {page?.items.map((e) => (
        <View key={e.id} style={{ gap: 4 }}>
          <Text>
            {e.type === "CHARGE" ? "Tahsilat" : "İade"} · {money(e.amountMinor)}{" "}
            · {new Date(e.createdAt).toLocaleString("tr-TR")}
          </Text>
          <Text>
            Kayıt: {e.id} ·{" "}
            {e.linkStatus === "MANUALLY_LINKED"
              ? "Manuel bağlantı (doğrulanmadı)"
              : e.linkStatus === "REVIEW_REQUIRED"
                ? "İnceleme gerekli"
                : "Bağlantı yok"}
          </Text>
          {!selected &&
            !draft &&
            !revoking &&
            (e.link
              ? link("Bağlantıyı iptal etmeyi değerlendir", () =>
                  setRevoking(e.link),
                )
              : link("Bu kaydı ekstreyle eşleştir", () => {
                  setSelected(e);
                  setType("CHARGE");
                }))}
        </View>
      ))}
      {page?.nextCursor &&
        !draft &&
        !revoking &&
        link("Daha eski işlemler", () => void run(() => load(true)))}
      {selected && !draft && (
        <>
          <Text>
            Seçilen kayıt: {selected.id} · {money(selected.amountMinor)}
          </Text>
          <Text>
            Hesap, IBAN, kart numarası veya müşteri bilgisi girmeyin. Her
            terminal/hesap için aynı takma kaynak kodunu kullanın.
          </Text>
          {field("Kaynak kodu (ör. TERMINAL-1)", alias, setAlias, 64)}
          {field("Tekil ekstre işlem referansı", reference, setReference, 64)}
          {field("Ekstre işlem tutarı (TL)", amount, setAmount, 20, true)}
          {(["CHARGE", "REFUND"] as const).map((v) => (
            <Pressable
              key={v}
              accessibilityRole="button"
              accessibilityState={{ selected: type === v }}
              disabled={busy}
              onPress={() => setType(v)}
            >
              <Text>
                {type === v ? "✓ " : ""}
                {v === "CHARGE" ? "Tahsilat" : "İade"}
              </Text>
            </Pressable>
          ))}
          {link("Bağlantıyı hazırla", prepare)}
          {link("Vazgeç", clearSelection)}
        </>
      )}
      {draft && (
        <>
          <Text>
            {draft.sourceAlias} · {draft.reference} ·{" "}
            {draft.type === "CHARGE" ? "Tahsilat" : "İade"} ·{" "}
            {money(draft.amountMinor)} · {draft.ledgerEntryId}
          </Text>
          <Text>
            Ekstreyi kendiniz kontrol ettiğinizi onaylayın. Bu, banka tarafından
            doğrulanmış işlem değildir.
          </Text>
          {link("Manuel bağlantıyı onayla", () => void run(confirm))}
          {link("Vazgeç", clearSelection)}
        </>
      )}
      {revoking && (
        <>
          <Text>
            Bağlantı iptali: {revoking.ledgerEntryId} ·{" "}
            {money(revoking.amountMinor)}. Yalnızca manuel bağlantı kaldırılır.
            Yönetici yetkisi gerekir.
          </Text>
          {link("Bağlantı iptalini onayla", () => void run(confirm))}
          {link("Vazgeç", clearSelection)}
        </>
      )}
    </View>
  );
}
