import { useState } from "react";
import { TextInput, View } from "react-native";
import { ticketDesk, type MvpApiClient } from "@beauty-platform/types";
import { AppointmentMaterials } from "./AppointmentMaterials";
import { ActionButton } from "./ActionButton";
import { AppText as Text, useOrzellPalette } from "./ui";

type Props = {
  api: MvpApiClient;
  busy: boolean;
  run: (operation: () => Promise<void>) => Promise<void>;
};

export function TicketDesk({
  api,
  busy,
  run,
  salons,
}: Props & { salons: ticketDesk.Salon[] }) {
  const palette = useOrzellPalette();
  const [salon, setSalon] = useState<ticketDesk.Salon>();
  const [page, setPage] = useState<ticketDesk.Page>();
  const [pending, confirm] = useState<ticketDesk.Appointment>();
  const [message, setMessage] = useState("");
  const [draftBlocked, setDraftBlocked] = useState(false);

  const [uncertain, mark] = useState<string>();
  const [receipts, show] =
    useState<Awaited<ReturnType<typeof ticketDesk.readIssued>>>();
  async function check(next: ticketDesk.Salon, target?: string) {
    if (
      draftBlocked ||
      (uncertain && (target !== uncertain || salon?.id !== next.id))
    )
      return;
    setSalon(next);
    setPage(undefined);
    confirm(undefined);
    show(undefined);
    setMessage("");
    try {
      const proof = await ticketDesk.readIssued(api, next.id, target);
      show(proof);
      if (target && proof.length) {
        mark(undefined);
        setMessage("Adisyon kaydı doğrulandı.");
      }
      if (!proof.length)
        setMessage(
          target
            ? "Kayıt doğrulanamadı. Yeniden kaydetmeden önce işletme sahibiyle kontrol edin."
            : "Bu yetki dönemine ait adisyon kaydı bulunamadı.",
        );
    } catch (error) {
      setMessage("Adisyon sonucu okunamadı. Kayıt isteği tekrarlanmadı.");
      throw error;
    }
  }
  async function open(next: ticketDesk.Salon) {
    if (draftBlocked || uncertain) return;
    show(undefined);
    setSalon(next);
    setPage(undefined);
    setMessage("");
    confirm(undefined);
    setPage(await ticketDesk.listAppointments(api, next.id));
  }
  async function issue() {
    if (!salon || !pending || draftBlocked || uncertain) return;
    try {
      await ticketDesk.issue(api, salon.id, pending);
    } catch (error) {
      mark(pending.id);
      confirm(undefined);
      setPage(undefined);
      show(undefined);
      setMessage(
        "Sonuç kesinleşmedi. Yeniden adisyon açmadan kaydı doğrulayın.",
      );
      throw error;
    }
    setPage(
      (current) =>
        current && {
          ...current,
          items: current.items.filter((row) => row.id !== pending.id),
        },
    );
    confirm(undefined);
    setMessage("Adisyon kaydedildi.");
  }

  return (
    <View
      style={{
        padding: 16,
        gap: 10,
        borderRadius: 20,
        borderWidth: 1,
        borderColor: palette.border,
        backgroundColor: palette.surface,
      }}
    >
      <Text
        accessibilityRole="header"
        style={{ fontWeight: "700", fontSize: 18 }}
      >
        Hizmet adisyonu
      </Text>
      {salons.map((item) => (
        <View key={item.id} style={{ gap: 4 }}>
          <ActionButton
            disabled={busy || draftBlocked || !!uncertain}
            title={item.name}
            onPress={() => void run(() => open(item))}
          />
          <ActionButton
            disabled={busy || draftBlocked || !!uncertain}
            title="Son adisyonlarım"
            accessibilityLabel={item.name + " · Son adisyonlarım"}
            onPress={() => void run(() => check(item))}
          />
        </View>
      ))}
      {draftBlocked && (
        <Text accessibilityRole="alert">
          Başka randevuya geçmeden sarf listesini tamamlayın veya taslaktan
          vazgeçin.
        </Text>
      )}
      {uncertain && salon && (
        <>
          <Text selectable>Randevu · {uncertain}</Text>
          <ActionButton
            disabled={busy}
            title="Adisyon sonucunu doğrula"
            onPress={() => void run(() => check(salon, uncertain))}
          />
          <ActionButton
            title="Doğrulamayı kapat"
            disabled={busy}
            onPress={() => {
              mark(undefined);
              setMessage(
                "Kayıt henüz doğrulanmadı. Yeni işlemden önce son adisyonlarınızı kontrol edin.",
              );
            }}
          />
        </>
      )}
      {salon && receipts && receipts.length > 0 && (
        <View style={{ gap: 8 }}>
          <Text accessibilityRole="header">
            {salon.name} · {uncertain ? "Adisyon kaydı" : "Son adisyonlarım"}
          </Text>
          {receipts.map((row) => (
            <Text key={row.ticketId} selectable>
              {new Date(row.createdAt).toLocaleString("tr-TR", {
                timeZone: salon.timezone,
              })}
              {"\n"}Randevu · {row.appointmentId}
              {"\n"}Adisyon · {row.ticketId}
            </Text>
          ))}
        </View>
      )}
      {!!message && <Text accessibilityRole="alert">{message}</Text>}
      {salon && page && (
        <>
          {!page.items.length && (
            <Text>Bu sayfada adisyon bekleyen randevu yok.</Text>
          )}
          {page.items.map((row) => (
            <View key={row.id} style={{ gap: 6, paddingVertical: 8 }}>
              <Text style={{ fontWeight: "600" }}>{row.label}</Text>
              <Text style={{ color: palette.muted }}>
                {ticketDesk.localStart(salon, row)}
                {row.professional && " · " + row.professional}
              </Text>
              {pending?.id === row.id ? (
                <>
                  <AppointmentMaterials
                    key={salon.id + ":" + row.id}
                    api={api}
                    businessId={salon.id}
                    appointmentId={row.id}
                    operator
                    onDraftChange={setDraftBlocked}
                    busy={busy}
                    run={run}
                  />
                  <Text style={{ color: palette.muted }}>
                    Ürün kullandıysan adisyonu kaydetmeden önce sarf listesini
                    onayla.
                  </Text>
                  <ActionButton
                    disabled={busy || draftBlocked}
                    title="Adisyonu kaydet"
                    onPress={() => void run(issue)}
                  />
                  <ActionButton
                    disabled={busy}
                    title="Vazgeç"
                    onPress={() => confirm(undefined)}
                  />
                </>
              ) : (
                <ActionButton
                  disabled={busy || draftBlocked}
                  accessibilityLabel={[
                    "Adisyon aç",
                    row.label,
                    ticketDesk.localStart(salon, row),
                    row.professional,
                  ]
                    .filter(Boolean)
                    .join(" · ")}
                  title="Adisyon aç"
                  onPress={() => {
                    confirm(row);
                    setMessage("");
                  }}
                />
              )}
            </View>
          ))}
          {page.nextCursor && (
            <ActionButton
              disabled={busy || draftBlocked}
              title="Daha eski randevular"
              onPress={() =>
                void run(async () => {
                  confirm(undefined);
                  setPage(
                    await ticketDesk.listAppointments(
                      api,
                      salon.id,
                      page.nextCursor ?? undefined,
                    ),
                  );
                })
              }
            />
          )}
        </>
      )}
    </View>
  );
}

export function TicketOperatorSettings({
  api,
  businessId,
  busy,
  run,
}: Props & { businessId: string }) {
  const palette = useOrzellPalette();
  const [rows, setRows] =
    useState<Awaited<ReturnType<typeof ticketDesk.listOperators>>>();
  const [email, setEmail] = useState("");
  type Change =
    | { kind: "grant"; email: string }
    | { kind: "revoke"; email: string; id: string; grantedAt: string };
  const [review, setReview] = useState<Change>();
  const [notice, setNotice] = useState("");
  const load = async () => {
    setReview(undefined);
    setRows(undefined);
    const latest = await ticketDesk.listOperators(api, businessId);
    setRows(latest);
    setNotice(latest.length ? "" : "Adisyon yetkisi verilmiş hesap yok.");
    return latest;
  };
  async function apply(change: Change) {
    setReview(undefined);
    setRows(undefined);
    setEmail("");
    setNotice(
      "İşlem sonucu doğrulanamadı. Yeniden işlem yapmadan önce yetkileri kontrol edin.",
    );
    try {
      if (change.kind === "grant")
        await ticketDesk.grant(api, businessId, change.email);
      else
        await ticketDesk.revoke(api, businessId, change.id, change.grantedAt);
    } catch (error) {
      // Never replay an uncertain write. Only a fresh owner-scoped list can show the current state.
      try {
        await load();
      } catch {
        throw error;
      }
      setNotice(
        "İşlem onayı alınamadı. Güncel yetkileri aşağıda kontrol edin.",
      );
      throw error;
    }
    const latest = await load();
    const matches =
      change.kind === "grant"
        ? latest.some((row) => row.email.trim().toLowerCase() === change.email)
        : !latest.some((row) => row.id === change.id);
    setNotice(
      matches
        ? change.kind === "grant"
          ? "Adisyon yetkisi doğrulandı."
          : "Yetkinin kaldırıldığı doğrulandı."
        : "Yetkiler değişti. Güncel listeyi kontrol edin.",
    );
  }
  return (
    <View style={{ gap: 10 }}>
      <Text accessibilityRole="header" style={{ fontWeight: "700" }}>
        Adisyon yetkileri
      </Text>
      {!!notice && <Text accessibilityRole="alert">{notice}</Text>}
      {review ? (
        <View style={{ gap: 8 }}>
          <Text selectable>{review.email}</Text>
          <Text>
            {review.kind === "grant"
              ? "Bu hesaba adisyon ve sarf girişi yetkisi verilecek. Bu yetki müşteri kartı, maliyet, kasa ve finans erişimi sağlamaz."
              : "Bu hesabın adisyon ve sarf erişimi kaldırılacak."}
          </Text>
          <ActionButton
            disabled={busy}
            title={
              review.kind === "grant"
                ? "Yetki vermeyi onayla"
                : "Yetkiyi kaldırmayı onayla"
            }
            onPress={() => void run(() => apply(review))}
          />
          <ActionButton
            disabled={busy}
            title="Vazgeç"
            onPress={() => setReview(undefined)}
          />
        </View>
      ) : !rows ? (
        <ActionButton
          disabled={busy}
          title="Adisyon yetkilerini aç"
          onPress={() =>
            void run(async () => {
              await load();
            })
          }
        />
      ) : (
        <>
          <TextInput
            accessibilityLabel="Hesap e-postası"
            value={email}
            onChangeText={setEmail}
            editable={!busy}
            maxLength={254}
            keyboardType="email-address"
            autoCapitalize="none"
            autoCorrect={false}
            placeholder="Hesap e-postası"
            placeholderTextColor={palette.muted}
            style={{
              color: palette.text,
              borderColor: palette.border,
              borderWidth: 1,
              borderRadius: 12,
              minHeight: 48,
              padding: 12,
            }}
          />
          <ActionButton
            disabled={busy || !email.trim()}
            title="Yetkiyi gözden geçir"
            onPress={() => {
              const normalized = email.trim().toLowerCase();
              if (
                rows.some(
                  (row) => row.email.trim().toLowerCase() === normalized,
                )
              ) {
                setNotice("Bu hesap zaten yetkili.");
                return;
              }
              setNotice("");
              setReview({ kind: "grant", email: normalized });
            }}
          />
          <ActionButton
            disabled={busy}
            title="Yetkileri yenile"
            onPress={() =>
              void run(async () => {
                await load();
              })
            }
          />
          {rows.map((row) => (
            <View key={row.id} style={{ gap: 6 }}>
              <Text>{row.email}</Text>
              <ActionButton
                disabled={busy || !row.grantedAt}
                title={
                  row.grantedAt
                    ? "Yetkiyi kaldır"
                    : "Yetki dönemi doğrulanamadı"
                }
                accessibilityLabel={row.email + " yetkisini kaldır"}
                onPress={() => {
                  if (!row.grantedAt) return;
                  setNotice("");
                  setReview({
                    kind: "revoke",
                    id: row.id,
                    email: row.email,
                    grantedAt: row.grantedAt,
                  });
                }}
              />
            </View>
          ))}
        </>
      )}
    </View>
  );
}
