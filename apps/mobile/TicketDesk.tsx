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

  async function open(next: ticketDesk.Salon) {
    setSalon(next);
    setPage(undefined);
    setMessage("");
    confirm(undefined);
    setPage(await ticketDesk.listAppointments(api, next.id));
  }
  async function issue() {
    if (!salon || !pending) return;
    await ticketDesk.issue(api, salon.id, pending);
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
        <ActionButton
          key={item.id}
          disabled={busy}
          title={item.name}
          onPress={() => void run(() => open(item))}
        />
      ))}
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
                  disabled={busy}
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
              disabled={busy}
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
