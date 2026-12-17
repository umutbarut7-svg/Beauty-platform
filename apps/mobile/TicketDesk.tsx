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
  const load = async () =>
    setRows(await ticketDesk.listOperators(api, businessId));
  return (
    <View style={{ gap: 10 }}>
      <Text accessibilityRole="header" style={{ fontWeight: "700" }}>
        Adisyon yetkileri
      </Text>
      {!rows ? (
        <ActionButton
          disabled={busy}
          title="Adisyon yetkilerini aç"
          onPress={() => void run(load)}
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
            title="Adisyon yetkisi ver"
            onPress={() =>
              void run(async () => {
                await ticketDesk.grant(api, businessId, email);
                setEmail("");
                await load();
              })
            }
          />
          {rows.map((row) => (
            <View key={row.id} style={{ gap: 6 }}>
              <Text>{row.email}</Text>
              <ActionButton
                disabled={busy}
                title="Yetkiyi kaldır"
                accessibilityLabel={row.email + " yetkisini kaldır"}
                onPress={() =>
                  void run(async () => {
                    await ticketDesk.revoke(api, businessId, row.id);
                    await load();
                  })
                }
              />
            </View>
          ))}
        </>
      )}
    </View>
  );
}
