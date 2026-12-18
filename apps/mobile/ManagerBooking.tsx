import { useEffect, useRef, useState } from "react";
import { randomUUID } from "expo-crypto";
import { Pressable, StyleSheet, TextInput, View } from "react-native";
import {
  businessAppointments as a,
  type MvpApiClient,
} from "@beauty-platform/types";
import {
  AppText as Text,
  bookingDateError,
  createThemedStyles,
  formatPrice,
  todayIso,
  useOrzellPalette,
} from "./ui";
import { StudioIcon } from "./StudioIcon";
import {
  managerBookingScope,
  sendManagerBooking,
  type ManagerBookingStore,
  type PendingManagerBooking,
} from "./manager-booking";

type Props = {
  api: MvpApiClient;
  entry?: a.BookingCustomerEntry;
  onEntryHandled?: (revision: number) => void;
  authScopeKey: string;
  businessId: string;
  timezone: string;
  agendaDay: string;
  busy: boolean;
  run: (action: () => Promise<void>) => Promise<void>;
  store: ManagerBookingStore;
  onCreated: (day: string) => void;
};

export function ManagerBooking({
  api,
  entry,
  onEntryHandled,
  authScopeKey,
  businessId,
  timezone,
  agendaDay,
  busy,
  run,
  store,
  onCreated,
}: Props) {
  const s = useStyles();
  const p = useOrzellPalette();
  const scope = managerBookingScope(authScopeKey, businessId);
  const [pending, setPending] = useState(() => store.get(scope));
  const [open, setOpen] = useState(false);
  const [search, setSearch] = useState("");
  const [customers, setCustomers] = useState<Awaited<
    ReturnType<typeof a.readBookingCustomers>
  > | null>(null);
  const [customerId, setCustomerId] = useState("");
  const [options, setOptions] = useState<a.BookingOption[] | null>(null);
  const [serviceId, setServiceId] = useState("");
  const [staffId, setStaffId] = useState("");
  const [locationId, setLocationId] = useState("");
  const [day, setDay] = useState(agendaDay);
  const [quote, setQuote] = useState<a.BookingQuote | null>(null);
  const [slot, setSlot] = useState<a.RescheduleSlot | null>(null);
  const [agreed, setAgreed] = useState(false);
  const [notice, setNotice] = useState("");
  const [reviewedPending, setReviewedPending] = useState(false);

  const customer = customers?.items.find((x) => x.id === customerId);
  const choices =
    options?.filter((option) => option.serviceId === serviceId) ?? [];
  const serviceChoices = [
    ...new Map(
      (options ?? []).map((option) => [option.serviceId, option.serviceName]),
    ).entries(),
  ];
  const chosen = choices.find((option) => option.staffId === staffId);
  const clock = new Intl.DateTimeFormat("tr-TR", {
    hour: "2-digit",
    minute: "2-digit",
    timeZone: timezone,
  });
  const fullTime = new Intl.DateTimeFormat("tr-TR", {
    dateStyle: "medium",
    timeStyle: "short",
    timeZone: timezone,
  });
  function resetQuote() {
    setQuote(null);
    setSlot(null);
    setAgreed(false);
  }
  function chooseCustomer(id: string) {
    setCustomerId(id);
    resetQuote();
  }
  function chooseService(id: string) {
    setServiceId(id);
    const providers = options?.filter((o) => o.serviceId === id) ?? [];
    const only = providers.length === 1 ? providers[0] : undefined;
    setStaffId(only?.staffId ?? "");
    setLocationId(only?.locations.length === 1 ? only.locations[0]!.id : "");
    resetQuote();
  }
  function chooseStaff(option: a.BookingOption) {
    setStaffId(option.staffId);
    setLocationId(option.locations.length === 1 ? option.locations[0]!.id : "");
    resetQuote();
  }
  async function searchCustomers() {
    setCustomers(null);
    chooseCustomer("");
    setNotice("");
    setCustomers(await a.readBookingCustomers(api, businessId, search));
  }
  async function loadOptions() {
    setOptions(null);
    setServiceId("");
    setStaffId("");
    setLocationId("");
    resetQuote();
    setOptions(await a.readBookingOptions(api, businessId));
  }
  async function selectCustomer(id: string) {
    chooseCustomer(id);
    if (!options) await loadOptions();
  }
  async function loadQuote() {
    resetQuote();
    setNotice("");
    const error = bookingDateError(day, todayIso(0, timezone));
    if (error) {
      setNotice(error);
      return;
    }
    if (!chosen || !customer || !locationId) return;
    setQuote(
      await a.readBookingQuote(
        api,
        businessId,
        {
          accountKind: customer.accountKind,
          businessCustomerId: customer.id,
          staffMemberId: chosen.staffId,
          serviceId: chosen.serviceId,
          locationId,
          date: day,
        },
        timezone,
      ),
    );
  }
  const appliedEntry = useRef<number | undefined>(undefined);
  useEffect(() => {
    if (
      !entry ||
      entry.businessId !== businessId ||
      busy ||
      appliedEntry.current === entry.revision
    )
      return;
    appliedEntry.current = entry.revision;
    onEntryHandled?.(entry.revision);
    if (pending || open || store.has(scope)) {
      setNotice("Önce açık randevu taslağını tamamlayın ya da kapatın.");
      return;
    }
    const id = entry.customerId;
    void run(async () => {
      setNotice("");
      const page = await a.readBookingCustomer(api, businessId, id);
      const catalogue = await a.readBookingOptions(api, businessId);
      setCustomers(page);
      setCustomerId(id);
      setOptions(catalogue);
      setSearch("");
      setDay(agendaDay);
      setServiceId("");
      setStaffId("");
      setLocationId("");
      resetQuote();
      setOpen(true);
    });
  }, [entry, businessId, busy]);
  async function submit(value: PendingManagerBooking) {
    setPending(value);
    setReviewedPending(false);
    resetQuote();
    setNotice("Sonuç doğrulanana kadar aynı randevu isteğini kullanın.");
    await sendManagerBooking(api, authScopeKey, businessId, store, value);
    setPending(undefined);
    setOpen(false);
    setSearch("");
    setCustomers(null);
    setCustomerId("");
    setServiceId("");
    setStaffId("");
    setLocationId("");
    setNotice("Randevu oluşturuldu. Güncel ajanda yenileniyor.");
    onCreated(value.day);
  }
  const action = (
    label: string,
    onPress: () => void,
    disabled = false,
    selected?: boolean,
    primary = false,
  ) => (
    <Pressable
      accessibilityRole="button"
      accessibilityState={{
        disabled: busy || disabled,
        ...(selected !== undefined ? { selected } : {}),
      }}
      disabled={busy || disabled}
      onPress={onPress}
      style={[
        s.button,
        primary && s.primary,
        selected && s.selected,
        (busy || disabled) && s.disabled,
      ]}
    >
      <Text style={[s.buttonText, primary && s.primaryText]}>{label}</Text>
    </Pressable>
  );

  if (pending)
    return (
      <View style={s.card}>
        <Text style={s.heading}>Randevu sonucu bekleniyor</Text>
        <Text style={s.help}>
          {fullTime.format(new Date(pending.command.startsAt))} ·{" "}
          {formatPrice(pending.command.price, pending.command.currency)}
        </Text>
        <Text style={s.help}>
          Yeni kayıt açmadan önce aynı işlem kimliğiyle sonucu doğrulayın.
        </Text>
        {action(
          "Aynı işlemle sonucu doğrula",
          () => void run(() => submit(pending)),
          false,
          undefined,
          true,
        )}
        <Pressable
          accessibilityRole="checkbox"
          accessibilityState={{ checked: reviewedPending }}
          onPress={() => setReviewedPending(!reviewedPending)}
          disabled={busy}
          style={[s.button, reviewedPending && s.selected]}
        >
          <Text>
            {reviewedPending ? "✓ " : ""}Takvimi kontrol ettim; bekleyen isteği
            kapatmak istediğimi doğruluyorum.
          </Text>
        </Pressable>
        {action(
          "Beklemeyi kapat",
          () => {
            if (!reviewedPending) return;
            store.delete(scope);
            setPending(undefined);
            setReviewedPending(false);
            setOpen(false);
            setNotice("Yeni randevudan önce ajandadaki kayıtları doğrulayın.");
          },
          !reviewedPending,
        )}
        {!!notice && <Text accessibilityLiveRegion="polite">{notice}</Text>}
      </View>
    );
  if (!open)
    return (
      <View style={{ gap: 8 }}>
        {!!notice && (
          <Text accessibilityLiveRegion="polite" style={s.help}>
            {notice}
          </Text>
        )}
        <Pressable
          accessibilityRole="button"
          disabled={busy}
          onPress={() => {
            setDay(agendaDay);
            setOpen(true);
            setNotice("");
          }}
          style={[s.button, s.add]}
        >
          <StudioIcon name="quick" size={20} color={p.lavender} />
          <Text style={s.buttonText}>Randevu ekle</Text>
        </Pressable>
      </View>
    );
  return (
    <View style={s.card}>
      <Text style={s.heading}>Yeni işletme randevusu</Text>
      <Text style={s.help}>
        İzinli CRM müşterisi için hizmet, uzman ve saati seçin. Tahsilat,
        otomatik mesaj veya yeni hesap oluşturulmaz.
      </Text>
      {customer ? (
        <View style={s.chosen}>
          <Text style={s.heading}>{customer.label}</Text>
          <Text style={s.help}>
            {customer.accountKind === "CRM_ONLY"
              ? "Hesapsız CRM"
              : "ORZELL hesabı bağlı"}
          </Text>
          {action("Müşteriyi değiştir", () => {
            chooseCustomer("");
            setCustomers(null);
            setSearch("");
          })}
        </View>
      ) : (
        <>
          <TextInput
            accessibilityLabel="Müşteri adı, telefon veya e-posta"
            placeholder="Müşteri ara"
            placeholderTextColor={p.muted}
            value={search}
            maxLength={100}
            editable={!busy}
            onChangeText={(value) => {
              setSearch(value);
              setCustomers(null);
              chooseCustomer("");
            }}
            style={s.input}
          />
          {action(
            "Müşteriyi ara",
            () => void run(searchCustomers),
            search.trim().length < 2,
          )}
          {customers?.limited && (
            <Text style={s.help}>Daha kesin arama yapın.</Text>
          )}
          {customers?.items.length === 0 && (
            <Text style={s.help}>Uygun CRM müşterisi bulunamadı.</Text>
          )}
          {customers?.items.map((c) => (
            <View key={c.id}>
              {action(
                c.label +
                  (c.accountKind === "CRM_ONLY" ? " · Hesapsız CRM" : ""),
                () => void run(() => selectCustomer(c.id)),
              )}
            </View>
          ))}
        </>
      )}
      {customer &&
        !options &&
        action("Hizmet ve uzmanları yükle", () => void run(loadOptions))}
      {customer && options && (
        <>
          <Text style={s.heading}>Hizmet</Text>
          {!serviceChoices.length && (
            <Text style={s.help}>
              Randevuya açık hizmet/uzman eşleşmesi yok.
            </Text>
          )}
          {serviceId ? (
            <View style={s.chosen}>
              <Text style={s.buttonText}>
                {serviceChoices.find(([id]) => id === serviceId)?.[1]}
              </Text>
              {action("Hizmeti değiştir", () => chooseService(""))}
            </View>
          ) : (
            <View style={s.wrap}>
              {serviceChoices.map(([id, label]) => (
                <View key={id} style={s.choice}>
                  {action(label, () => chooseService(id))}
                </View>
              ))}
            </View>
          )}
          {!!serviceId && (
            <>
              <Text style={s.heading}>Uzman</Text>
              <View style={s.wrap}>
                {choices.map((o) => (
                  <View key={o.staffId} style={s.choice}>
                    {action(
                      o.staffName,
                      () => chooseStaff(o),
                      false,
                      o.staffId === staffId,
                    )}
                  </View>
                ))}
              </View>
            </>
          )}
          {chosen && (
            <>
              <Text style={s.heading}>Konum</Text>
              <View style={s.wrap}>
                {chosen.locations.map((loc) => (
                  <View key={loc.id} style={s.choice}>
                    {action(
                      loc.name,
                      () => {
                        setLocationId(loc.id);
                        resetQuote();
                      },
                      false,
                      locationId === loc.id,
                    )}
                  </View>
                ))}
              </View>
              <Text style={s.heading}>Randevu tarihi</Text>
              <TextInput
                accessibilityLabel="Randevu tarihi (YYYY-MM-DD)"
                placeholder="YYYY-MM-DD"
                placeholderTextColor={p.muted}
                value={day}
                maxLength={10}
                editable={!busy}
                onChangeText={(value) => {
                  setDay(value);
                  resetQuote();
                  setNotice("");
                }}
                style={s.input}
              />
              {action(
                "Uygun saatleri ve fiyatı göster",
                () => void run(loadQuote),
                !locationId || !day,
                undefined,
                true,
              )}
            </>
          )}
        </>
      )}
      {quote && (
        <>
          <Text style={s.heading}>
            {formatPrice(quote.price, quote.currency)}
          </Text>
          <Text style={s.help}>
            {quote.slots.length
              ? "Uygun başlangıç saatleri"
              : "Seçilen gün için uygun saat bulunamadı."}
          </Text>
          <View style={s.wrap}>
            {quote.slots.map((t) => (
              <View key={t.startsAt} style={s.choice}>
                {action(
                  clock.format(new Date(t.startsAt)) +
                    " – " +
                    clock.format(new Date(t.endsAt)),
                  () => {
                    setSlot(t);
                    setAgreed(false);
                  },
                  false,
                  slot?.startsAt === t.startsAt,
                )}
              </View>
            ))}
          </View>
        </>
      )}
      {quote && slot && (
        <View style={s.chosen}>
          <Text style={s.heading}>Randevu özeti</Text>
          <Text>
            {customer?.label} · {chosen?.serviceName} · {chosen?.staffName}
          </Text>
          <Text>
            {fullTime.format(new Date(slot.startsAt))} –{" "}
            {clock.format(new Date(slot.endsAt))}
          </Text>
          <Text style={s.heading}>
            {formatPrice(quote.price, quote.currency)}
          </Text>
          {quote.accountKind === "CRM_ONLY" && (
            <Text style={s.help}>Müşteriye yeni ORZELL hesabı açılmaz.</Text>
          )}
          <Pressable
            accessibilityRole="checkbox"
            accessibilityState={{ checked: agreed }}
            disabled={busy}
            onPress={() => setAgreed(!agreed)}
            style={[s.button, agreed && s.selected]}
          >
            <Text>
              {agreed ? "✓ " : ""}Müşterinin hizmet, saat ve fiyatı kabul
              ettiğini doğruluyorum.
            </Text>
          </Pressable>
          {action(
            "Randevuyu onayla",
            () =>
              void run(async () => {
                const command = a.prepareBooking(
                  quote,
                  slot,
                  randomUUID(),
                  agreed,
                );
                await submit({ command, day: quote.date });
              }),
            !agreed,
            undefined,
            true,
          )}
        </View>
      )}
      {!!notice && (
        <Text accessibilityLiveRegion="polite" style={s.help}>
          {notice}
        </Text>
      )}
      {action("Vazgeç", () => {
        setOpen(false);
        resetQuote();
        setNotice("");
      })}
    </View>
  );
}

const useStyles = createThemedStyles((p) =>
  StyleSheet.create({
    card: {
      padding: 14,
      gap: 12,
      backgroundColor: p.surface,
      borderColor: p.border,
      borderWidth: 1,
      borderRadius: 18,
    },
    heading: { fontSize: 17, fontWeight: "600", color: p.text },
    help: { fontSize: 13, color: p.muted },
    chosen: {
      backgroundColor: p.field,
      borderColor: p.border,
      borderWidth: 1,
      borderRadius: 14,
      padding: 12,
      gap: 8,
    },
    button: {
      minHeight: 44,
      paddingHorizontal: 12,
      paddingVertical: 10,
      borderWidth: 1,
      borderColor: p.border,
      borderRadius: 12,
      backgroundColor: p.field,
      justifyContent: "center",
    },
    buttonText: { color: p.lavender, fontWeight: "600" },
    selected: { borderColor: p.lavender, backgroundColor: p.raised },
    primary: { backgroundColor: p.primary, borderColor: p.primary },
    primaryText: { color: "#fff" },
    add: {
      flexDirection: "row",
      alignItems: "center",
      justifyContent: "center",
      gap: 8,
      borderColor: p.lavender,
      backgroundColor: p.raised,
    },
    disabled: { opacity: 0.55 },
    input: {
      color: p.text,
      backgroundColor: p.field,
      borderColor: p.border,
      borderWidth: 1,
      minHeight: 44,
      paddingHorizontal: 12,
      borderRadius: 12,
    },
    wrap: { flexDirection: "row", flexWrap: "wrap", gap: 6 },
    choice: { maxWidth: "100%" },
  }),
);
