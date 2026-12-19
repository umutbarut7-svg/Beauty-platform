import { useEffect, useRef, useState, type ReactNode } from "react";
import { randomUUID } from "expo-crypto";
import { TextInput, View } from "react-native";
import {
  ApiError,
  businessCustomers as crm,
  readCustomerFormulas,
  formulaQuantityLabel,
  type CustomerFormulaPage,
  type MvpApiClient,
  type MvpBooking,
} from "@beauty-platform/types";
import {
  AppText as Text,
  formatPrice,
  useOrzellPalette,
  statusLabels,
} from "./ui";
import {
  customerPaymentAmount,
  hasCustomerActivity,
  listBusinessCustomers,
  readAppointmentCustomers,
  readBusinessCustomer,
  readCustomerActivity,
  readCustomerAppointment,
  type BusinessCustomer,
  type CustomerActivityItem,
  type CustomerActivitySection,
  type CustomerAppointment,
  type CustomerDetail,
} from "./src/business-customers";

export type NoteCreate = Extract<crm.CrmCreateCommand, { operation: "NOTE" }>;

type ActionButton = (
  label: string,
  action: () => Promise<void>,
  secondary?: boolean,
) => ReactNode;

const sections: Array<[CustomerActivitySection, string, string]> = [
  ["appointments", "Randevular", "Randevu kaydı bulunamadı."],
  ["services", "Alınan hizmetler", "Tamamlanan hizmet kaydı bulunamadı."],
  [
    "payments",
    "Tahsilatlar ve iadeler",
    "Randevuya bağlı tahsilat veya iade kaydı bulunamadı.",
  ],
  [
    "retail",
    "Perakende satışlar",
    "Müşteriye bağlı perakende kayıt bulunamadı.",
  ],
  ["operations", "İşlem geçmişi", "Randevu durum değişikliği bulunamadı."],
];

function customerLabel(customer: BusinessCustomer) {
  return (
    [customer.firstName, customer.lastName].filter(Boolean).join(" ") ||
    customer.email ||
    customer.accountEmail ||
    customer.phone ||
    customer.alternateEmail ||
    "Müşteri profili"
  );
}

const date = (value: string) => new Date(value).toLocaleString("tr-TR");
const status = (value: string) =>
  statusLabels[value] ?? "Durum bilgisi alınamadı";

function activityLabel(item: CustomerActivityItem) {
  if ("ticketId" in item)
    return `Perakende · ${date(item.createdAt)} · ${item.type === "SALE" ? "Adisyon brüt değeri (tahsilat değil)" : item.type === "CHARGE" ? "Tahsilat" : "İade"} · ${customerPaymentAmount(item)}`;
  if ("appointment" in item)
    return `${item.appointment.service.name} · ${date(item.changedAt)} · ${item.fromStatus ? `${status(item.fromStatus)} → ` : ""}${status(item.toStatus)}`;
  if ("appointmentId" in item)
    return `${item.serviceName} · ${date(item.createdAt)} · ${item.type === "REFUND" ? "İade" : "Tahsilat"} · ${customerPaymentAmount(item)}`;
  return `${item.service.name} · ${date(item.startsAt)} · ${status(item.status)}`;
}

function LegacyHistory({ items }: { items: MvpBooking[] }) {
  return (
    <>
      <Text style={{ fontWeight: "700" }}>Son randevular</Text>
      {!items.length && <Text>Randevu kaydı bulunamadı.</Text>}
      {items.map((item) => (
        <Text key={item.id}>
          {item.service.name} · {date(item.startsAt)} · {status(item.status)}
        </Text>
      ))}
    </>
  );
}

function CustomerFormulaHistory({
  api,
  businessId,
  customerId,
  button,
}: {
  api: MvpApiClient;
  businessId: string;
  customerId: string;
  button: ActionButton;
}) {
  const palette = useOrzellPalette();
  const [page, setPage] = useState<CustomerFormulaPage>();
  const load = async (more = false) => {
    if (more && !page?.nextCursor) return;
    const result = await readCustomerFormulas(
      api,
      businessId,
      customerId,
      more ? (page?.nextCursor ?? undefined) : undefined,
    );
    setPage((current) =>
      more && current
        ? {
            ...result,
            items: [
              ...current.items,
              ...result.items.filter(
                (row) =>
                  !current.items.some(
                    (visit) => visit.appointmentId === row.appointmentId,
                  ),
              ),
            ],
          }
        : result,
    );
  };
  return (
    <View style={{ gap: 8 }}>
      {button(
        page ? "Boya formüllerini yenile" : "Geçmiş boya formülleri",
        () => load(),
        true,
      )}
      {page && (
        <>
          {!page.items.length && (
            <Text style={{ color: palette.muted }}>
              Bu sayfada renk koduyla onaylanmış formül yok.
            </Text>
          )}
          {page.items.map((visit) => (
            <View
              key={visit.appointmentId}
              style={{
                gap: 8,
                borderWidth: 1,
                borderColor: palette.border,
                borderRadius: 16,
                padding: 12,
                backgroundColor: palette.field,
              }}
            >
              <Text style={{ fontWeight: "700" }}>
                {date(visit.startsAt)} · {status(visit.status)}
              </Text>
              {visit.staffName && (
                <Text style={{ color: palette.muted }}>
                  Uzman: {visit.staffName}
                </Text>
              )}
              {visit.correctedAt && (
                <Text
                  style={{
                    color: palette.lavender,
                    fontWeight: "600",
                    fontSize: 12,
                  }}
                >
                  Düzeltilmiş formül · {date(visit.correctedAt)}
                </Text>
              )}
              {visit.services.map((group) => (
                <View key={group.serviceId} style={{ gap: 5 }}>
                  <Text style={{ fontWeight: "700", color: palette.lavender }}>
                    {group.serviceName}
                  </Text>
                  {group.items.map((line) => (
                    <Text key={line.productId}>
                      {[
                        line.brand,
                        line.productName,
                        line.colorCode ? "Renk " + line.colorCode : undefined,
                        line.sku,
                      ]
                        .filter(Boolean)
                        .join(" · ")}{" "}
                      · {formulaQuantityLabel(line)}
                    </Text>
                  ))}
                </View>
              ))}
              <Text style={{ color: palette.muted, fontSize: 12 }}>
                Gerçek kullanım kaydı · {date(visit.recordedAt)}
              </Text>
            </View>
          ))}
          {!!page.nextCursor &&
            button("Daha eski boya formülleri", () => load(true), true)}
        </>
      )}
    </View>
  );
}

function CustomerProfileEdit({
  api,
  businessId,
  customer,
  button,
  refresh,
}: {
  api: MvpApiClient;
  businessId: string;
  customer: BusinessCustomer;
  button: ActionButton;
  refresh: () => Promise<void>;
}) {
  const [edit, setEdit] = useState<
    | { kind: "name"; draft: crm.CustomerNameEdit }
    | { kind: "contact"; draft: crm.CustomerContactEdit }
    | null
  >(null);
  const [confirmed, setConfirmed] = useState(false);
  const [message, setMessage] = useState("");
  const [refreshRequired, setRefreshRequired] = useState(false);
  if (!customer.updatedAt) return null;

  async function save() {
    if (!edit || !confirmed) return;
    setEdit(null);
    setConfirmed(false);
    setRefreshRequired(true);
    setMessage("Sonucu doğrulamak için müşteri kartını yenileyin.");
    if (edit.kind === "name")
      await crm.reviseCustomerName(api, businessId, customer, edit.draft);
    else await crm.reviseCustomerContact(api, businessId, customer, edit.draft);
    await refresh();
    setRefreshRequired(false);
    setMessage("Müşteri profili güncellendi.");
  }

  return (
    <View style={{ gap: 8 }}>
      {!!message && <Text accessibilityLiveRegion="polite">{message}</Text>}
      {refreshRequired ? (
        button(
          "Müşteri kartını yenile",
          async () => {
            await refresh();
            setRefreshRequired(false);
            setMessage("");
          },
          true,
        )
      ) : !edit ? (
        <>
          {button(
            "Ad ve soyadı düzenle",
            async () => {
              setMessage("");
              setEdit({
                kind: "name",
                draft: {
                  firstName: customer.firstName ?? "",
                  lastName: customer.lastName ?? "",
                },
              });
            },
            true,
          )}
          {button(
            "İletişim bilgilerini düzenle",
            async () => {
              setMessage("");
              setEdit({
                kind: "contact",
                draft: {
                  phone: customer.phone ?? "",
                  email: customer.email ?? "",
                  alternateEmail: customer.alternateEmail ?? "",
                },
              });
            },
            true,
          )}
        </>
      ) : (
        <>
          {edit.kind === "name" ? (
            <>
              <ProfileField
                label="Ad"
                value={edit.draft.firstName}
                maxLength={100}
                editable={!confirmed}
                change={(firstName) =>
                  setEdit({ ...edit, draft: { ...edit.draft, firstName } })
                }
              />
              <ProfileField
                label="Soyad"
                value={edit.draft.lastName}
                maxLength={100}
                editable={!confirmed}
                change={(lastName) =>
                  setEdit({ ...edit, draft: { ...edit.draft, lastName } })
                }
              />
            </>
          ) : (
            <>
              <ProfileField
                label="Telefon"
                value={edit.draft.phone}
                maxLength={26}
                editable={!confirmed}
                change={(phone) =>
                  setEdit({ ...edit, draft: { ...edit.draft, phone } })
                }
              />
              <ProfileField
                label="E-posta"
                value={edit.draft.email}
                maxLength={254}
                editable={!confirmed}
                change={(email) =>
                  setEdit({ ...edit, draft: { ...edit.draft, email } })
                }
              />
              <ProfileField
                label="Alternatif e-posta"
                value={edit.draft.alternateEmail}
                maxLength={254}
                editable={!confirmed}
                change={(alternateEmail) =>
                  setEdit({ ...edit, draft: { ...edit.draft, alternateEmail } })
                }
              />
            </>
          )}
          {button(
            "Vazgeç",
            async () => {
              setEdit(null);
              setConfirmed(false);
            },
            true,
          )}
          {confirmed
            ? button("Bu müşterinin profil değişikliğini kaydet", save)
            : button("Profil değişikliğini gözden geçir", async () => {
                if (edit.kind === "name") {
                  if (!edit.draft.firstName.trim()) {
                    setMessage("Ad ve soyad girin.");
                    return;
                  }
                } else {
                  try {
                    crm.prepareContactEdit(edit.draft);
                  } catch {
                    setMessage("Geçerli telefon ve e-posta bilgileri girin.");
                    return;
                  }
                }
                setMessage("");
                setConfirmed(true);
              })}
        </>
      )}
    </View>
  );
}

function ProfileField({
  label,
  value,
  maxLength,
  editable,
  change,
}: {
  label: string;
  value: string;
  maxLength: number;
  editable: boolean;
  change: (value: string) => void;
}) {
  const palette = useOrzellPalette();
  return (
    <TextInput
      accessibilityLabel={label}
      placeholder={label}
      placeholderTextColor={palette.muted}
      style={{
        color: palette.text,
        backgroundColor: palette.field,
        padding: 12,
      }}
      value={value}
      maxLength={maxLength}
      editable={editable}
      onChangeText={change}
    />
  );
}

function CustomerCard({
  api,
  businessId,
  detail,
  button,
  back,
  activityAvailable,
  retailAvailable,
  canReadInventory,
  refreshProfile,
  authScopeKey,
  pendingNotes,
  onStartVisit,
  renderRetailSale,
  renderRetailCollection,
}: {
  api: MvpApiClient;
  businessId: string;
  detail: CustomerDetail;
  button: ActionButton;
  back: () => void;
  activityAvailable: boolean;
  retailAvailable: boolean;
  canReadInventory: boolean;
  refreshProfile: () => Promise<void>;
  authScopeKey: string;
  pendingNotes: Map<string, NoteCreate>;
  onStartVisit?: (id: string) => void;
  renderRetailSale?: (id: string) => ReactNode;
  renderRetailCollection?: (customerId: string, ticketId: string) => ReactNode;
}) {
  const palette = useOrzellPalette();
  const { customer, summary } = detail;
  const [retailOpen, setRetailOpen] = useState(false);
  const [retailTicketId, setRetailTicketId] = useState<string | null>(null);
  const [selected, setSelected] = useState<CustomerAppointment | null>(null);
  const [activity, setActivity] = useState<{
    section: CustomerActivitySection;
    items: CustomerActivityItem[];
    nextCursor: string | null;
  } | null>(null);
  const [message, setMessage] = useState("");
  const [notes, setNotes] = useState<Awaited<
    ReturnType<typeof crm.readCustomerNotes>
  > | null>(null);
  const [noteMessage, setNoteMessage] = useState("");
  const [edit, setEdit] = useState<{ id: string; draft: string } | null>(null);
  const [confirmation, setConfirmation] = useState(false);
  const noteScope = JSON.stringify([authScopeKey, businessId, customer.id]);
  const [newNote, setNewNote] = useState<string | null>(null);
  const [newNoteConfirmed, setNewNoteConfirmed] = useState(false);
  const pendingNote = pendingNotes.get(noteScope);

  async function createNote(command: NoteCreate) {
    pendingNotes.set(noteScope, command);
    setNewNote(null);
    setNewNoteConfirmed(false);
    setNoteMessage(
      "İşlem doğrulanana kadar yalnızca aynı not isteğini tekrar gönderin.",
    );
    try {
      await crm.postCrmCreate(api, businessId, command);
    } catch (error) {
      if (error instanceof ApiError && error.status === 403) {
        pendingNotes.delete(noteScope);
        setNoteMessage("Müşteri notu ekleme yetkiniz yok.");
        return;
      }
      throw error;
    }
    pendingNotes.delete(noteScope);
    await loadNotes();
  }

  async function loadNotes() {
    setNotes(null);
    setEdit(null);
    setConfirmation(false);
    setNoteMessage("");
    try {
      setNotes(await crm.readCustomerNotes(api, businessId, customer.id));
    } catch (error) {
      if (error instanceof ApiError && error.status === 403) {
        setNoteMessage("Müşteri notlarını görüntüleme yetkiniz yok.");
        return;
      }
      throw error;
    }
  }

  async function saveNote(
    note: Awaited<ReturnType<typeof crm.readCustomerNotes>>[number],
    draft: string,
  ) {
    setNotes(null);
    setEdit(null);
    setConfirmation(false);
    setNoteMessage(
      "Sonucu doğrulamak için müşteri notlarını yeniden yükleyin.",
    );
    try {
      await crm.reviseCustomerNote(api, businessId, customer.id, note, draft);
    } catch (error) {
      if (error instanceof ApiError && error.status === 409) {
        setNoteMessage(
          "Not değişmiş. Güncel notları yükleyip tekrar kontrol edin.",
        );
        return;
      }
      if (error instanceof ApiError && error.status === 403) {
        setNoteMessage("Müşteri notlarını düzenleme yetkiniz yok.");
        return;
      }
      throw error;
    }
    await loadNotes();
  }

  async function load(section: CustomerActivitySection, cursor?: string) {
    setMessage("");
    if (!cursor) setActivity(null);
    try {
      const page = await readCustomerActivity(
        api,
        businessId,
        customer.id,
        section,
        cursor,
      );
      setActivity((previous) => {
        const items =
          cursor && previous?.section === section
            ? [
                ...previous.items,
                ...page.items.filter(
                  (item) => !previous.items.some(({ id }) => id === item.id),
                ),
              ]
            : page.items;
        return { section, items, nextCursor: page.nextCursor };
      });
    } catch (error) {
      if (error instanceof ApiError && error.status === 403) {
        setMessage("Bu geçmişi görüntüleme yetkiniz yok.");
        return;
      }
      throw error;
    }
  }

  if (
    (retailOpen && renderRetailSale) ||
    (retailTicketId && renderRetailCollection)
  )
    return (
      <>
        {button(
          "Müşteri kartına dön",
          async () => {
            setRetailOpen(false);
            setRetailTicketId(null);
            setActivity(null);
            await refreshProfile();
          },
          true,
        )}
        <Text style={{ fontSize: 20, fontWeight: "700" }}>
          {customerLabel(customer)}
        </Text>
        {retailTicketId
          ? renderRetailCollection?.(customer.id, retailTicketId)
          : renderRetailSale?.(customer.id)}
      </>
    );

  if (selected)
    return (
      <>
        {button("Müşteri kartına dön", async () => setSelected(null), true)}
        <Text style={{ fontSize: 20, fontWeight: "700" }}>
          {selected.service.name}
        </Text>
        <Text>
          {status(selected.status)} · {date(selected.startsAt)} –{" "}
          {date(selected.endsAt)}
        </Text>
        {selected.location && <Text>Konum: {selected.location.name}</Text>}
        {selected.staff && <Text>Uzman: {selected.staff.displayName}</Text>}
        <Text>
          Randevu tutarı: {formatPrice(selected.price, selected.currency)}
        </Text>
      </>
    );

  return (
    <>
      {button("Müşteri listesine dön", async () => back(), true)}
      <View
        style={{
          flexDirection: "row",
          alignItems: "center",
          gap: 12,
          padding: 12,
          borderWidth: 1,
          borderColor: palette.border,
          borderRadius: 16,
          backgroundColor: palette.field,
        }}
      >
        <View
          style={{
            width: 48,
            height: 48,
            borderRadius: 24,
            alignItems: "center",
            justifyContent: "center",
            backgroundColor: palette.raised,
          }}
        >
          <Text
            style={{ fontSize: 20, fontWeight: "600", color: palette.lavender }}
          >
            {customerLabel(customer)
              .trim()
              .slice(0, 1)
              .toLocaleUpperCase("tr-TR")}
          </Text>
        </View>
        <View style={{ flex: 1, gap: 4 }}>
          <Text style={{ fontSize: 20, fontWeight: "700" }}>
            {customerLabel(customer)}
          </Text>
          {customer.phone && (
            <Text style={{ color: palette.muted }}>{customer.phone}</Text>
          )}
          {customer.fullSalonSource && (
            <Text style={{ color: palette.muted }}>
              Full Salon · {customer.fullSalonSource.rowNumber}. kaynak satırı
              {!customer.phone && customer.fullSalonSource.originalPhone
                ? " · Kaynak telefon (inceleme): " +
                  customer.fullSalonSource.originalPhone
                : ""}
            </Text>
          )}
        </View>
      </View>
      {renderRetailSale &&
        button("Ürün adisyonu aç", async () => setRetailOpen(true))}
      {onStartVisit &&
        button("Yeni ziyaret / adisyon hazırlığı", async () =>
          onStartVisit(customer.id),
        )}
      <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 8 }}>
        {[
          { label: "Tamamlanan", value: String(summary.completedAppointments) },
          { label: "Yaklaşan", value: String(summary.upcomingAppointments) },
          ...(summary.lastVisitAt
            ? [{ label: "Son ziyaret", value: date(summary.lastVisitAt) }]
            : []),
          ...(summary.nextAppointmentAt
            ? [
                {
                  label: "Sonraki randevu",
                  value: date(summary.nextAppointmentAt),
                },
              ]
            : []),
        ].map((item) => (
          <View
            key={item.label}
            style={{
              flex: 1,
              minWidth: 130,
              borderRadius: 14,
              backgroundColor: palette.field,
              borderWidth: 1,
              borderColor: palette.border,
              padding: 12,
              gap: 5,
            }}
          >
            <Text style={{ fontSize: 12, color: palette.muted }}>
              {item.label}
            </Text>
            <Text style={{ fontWeight: "700", color: palette.lavender }}>
              {item.value}
            </Text>
          </View>
        ))}
      </View>
      {customer.email && <Text>{customer.email}</Text>}
      {customer.accountEmail && customer.accountEmail !== customer.email && (
        <Text>{customer.accountEmail}</Text>
      )}
      {customer.alternateEmail && (
        <Text>Alternatif e-posta: {customer.alternateEmail}</Text>
      )}
      <CustomerProfileEdit
        api={api}
        businessId={businessId}
        customer={customer}
        button={button}
        refresh={refreshProfile}
      />
      {canReadInventory && (
        <CustomerFormulaHistory
          key={businessId + ":" + customer.id}
          api={api}
          businessId={businessId}
          customerId={customer.id}
          button={button}
        />
      )}
      {!!customer.tags?.length && (
        <Text>
          Etiketler: {customer.tags.map(({ tag }) => tag.name).join(", ")}
        </Text>
      )}
      {customer.notes && <Text>Profil notu: {customer.notes}</Text>}
      {button("Müşteri notlarını getir", loadNotes, true)}
      {!!noteMessage && <Text accessibilityRole="alert">{noteMessage}</Text>}
      {pendingNote
        ? button("Aynı not isteğini yeniden gönder", () =>
            createNote(pendingNote),
          )
        : newNote === null &&
          button(
            "Yeni not ekle",
            async () => {
              setNewNote("");
              setNewNoteConfirmed(false);
            },
            true,
          )}
      {newNote !== null && !pendingNote && (
        <>
          <TextInput
            accessibilityLabel="Yeni müşteri notu"
            style={{ color: palette.text, backgroundColor: palette.field }}
            value={newNote}
            maxLength={2000}
            multiline
            editable={!newNoteConfirmed}
            onChangeText={setNewNote}
          />
          {button(
            "Vazgeç",
            async () => {
              setNewNote(null);
              setNewNoteConfirmed(false);
            },
            true,
          )}
          {!!newNote.trim() &&
            (newNoteConfirmed
              ? button("Bu müşterinin notunu onayla ve ekle", async () => {
                  const command = crm.prepareNoteCreate(
                    businessId,
                    customer.id,
                    randomUUID(),
                    newNote,
                  );
                  if (command.operation === "NOTE") await createNote(command);
                })
              : button("Yeni notu gözden geçir", async () =>
                  setNewNoteConfirmed(true),
                ))}
        </>
      )}
      {notes && (
        <>
          {!notes.length && <Text>Müşteri notu bulunamadı.</Text>}
          {notes.map((note) => (
            <View key={note.id} style={{ gap: 8 }}>
              <Text>{note.content}</Text>
              <Text>{date(note.updatedAt ?? note.createdAt)}</Text>
              {note.updatedAt &&
                edit?.id !== note.id &&
                button(
                  "Notu düzenle",
                  async () => {
                    setEdit({ id: note.id, draft: note.content });
                    setConfirmation(false);
                  },
                  true,
                )}
              {edit?.id === note.id && (
                <>
                  <TextInput
                    accessibilityLabel="Müşteri notu"
                    style={{
                      color: palette.text,
                      backgroundColor: palette.field,
                    }}
                    value={edit.draft}
                    maxLength={2000}
                    multiline
                    editable={!confirmation}
                    onChangeText={(draft) => setEdit({ id: note.id, draft })}
                  />
                  {button(
                    "Vazgeç",
                    async () => {
                      setEdit(null);
                      setConfirmation(false);
                    },
                    true,
                  )}
                  {edit.draft.trim() &&
                    edit.draft.trim() !== note.content &&
                    (confirmation
                      ? button("Bu müşterinin not değişikliğini kaydet", () =>
                          saveNote(note, edit.draft),
                        )
                      : button("Not değişikliğini gözden geçir", async () =>
                          setConfirmation(true),
                        ))}
                </>
              )}
            </View>
          ))}
        </>
      )}

      {summary.totalAppointments !== undefined && (
        <Text>Toplam randevu: {summary.totalAppointments}</Text>
      )}
      {summary.completedValuesByCurrency?.map(
        ({ currency, completedAppointmentValue }) =>
          completedAppointmentValue !== null && (
            <Text key={currency}>
              Tamamlanan randevu değeri (tahsilat değil):{" "}
              {formatPrice(completedAppointmentValue, currency)}
            </Text>
          ),
      )}
      {!activityAvailable && (
        <LegacyHistory items={detail.recentAppointments ?? []} />
      )}
      {activityAvailable &&
        sections
          .filter(([section]) => section !== "retail" || retailAvailable)
          .map(([section, label]) => (
            <View key={section}>
              {button(
                label,
                () => load(section),
                activity?.section !== section,
              )}
            </View>
          ))}
      {!!message && <Text accessibilityRole="alert">{message}</Text>}
      {activity && (
        <>
          {!activity.items.length && (
            <Text>
              {sections.find(([section]) => section === activity.section)?.[2]}
            </Text>
          )}
          {activity.items.map((item) => (
            <View key={item.id}>
              {"ticketId" in item ? (
                <>
                  <Text>{activityLabel(item)}</Text>
                  {renderRetailCollection &&
                    button(
                      "Adisyon ve tahsilatı aç",
                      async () => setRetailTicketId(item.ticketId),
                      true,
                    )}
                </>
              ) : (
                button(
                  activityLabel(item),
                  async () => {
                    const appointmentId =
                      "appointment" in item
                        ? item.appointment.id
                        : "appointmentId" in item
                          ? item.appointmentId
                          : item.id;
                    setSelected(
                      await readCustomerAppointment(
                        api,
                        businessId,
                        customer.id,
                        appointmentId,
                      ),
                    );
                  },
                  true,
                )
              )}
            </View>
          ))}
          {activity.nextCursor &&
            button(
              "Daha fazla göster",
              () => load(activity.section, activity.nextCursor ?? undefined),
              true,
            )}
        </>
      )}
    </>
  );
}

export type CustomerCreate = Extract<
  crm.CrmCreateCommand,
  { operation: "CUSTOMER" }
>;

export function BusinessCustomers({
  api,
  businessId,
  canReadInventory = false,
  authScopeKey,
  pendingNotes,
  pendingCustomers,
  initialCustomerId,
  onStartVisit,
  renderRetailSale,
  renderRetailCollection,
  button,
  input,
}: {
  api: MvpApiClient;
  businessId: string;
  canReadInventory?: boolean;
  authScopeKey: string;
  pendingNotes: Map<string, NoteCreate>;
  pendingCustomers: Map<string, CustomerCreate>;
  initialCustomerId?: string;
  onStartVisit?: (id: string) => void;
  renderRetailSale?: (id: string) => ReactNode;
  renderRetailCollection?: (customerId: string, ticketId: string) => ReactNode;
  button: ActionButton;
  input: (
    label: string,
    value: string,
    change: (value: string) => void,
  ) => ReactNode;
}) {
  const palette = useOrzellPalette();
  const [search, setSearch] = useState("");
  const [newCustomer, setNewCustomer] = useState<crm.NewCustomerDraft | null>(
    null,
  );
  const [confirmedCustomer, setConfirmedCustomer] =
    useState<CustomerCreate | null>(null);
  const [createMessage, setCreateMessage] = useState("");
  const pendingScope = JSON.stringify([authScopeKey, businessId]);
  const pendingCustomer = pendingCustomers.get(pendingScope);

  async function createCustomer(command: CustomerCreate) {
    pendingCustomers.set(pendingScope, command);
    setCreateMessage("Sonuç doğrulanana kadar aynı müşteri isteğini kullanın.");
    setConfirmedCustomer(null);
    setNewCustomer(null);
    let receipt: { id: string };
    try {
      receipt = await crm.postCrmCreate(api, businessId, command);
    } catch (error) {
      if (error instanceof ApiError && [400, 403, 409].includes(error.status)) {
        pendingCustomers.delete(pendingScope);
        setCreateMessage(
          error.status === 409
            ? "Müşteri kaydı çakıştı. Telefon veya e-posta ile mevcut kaydı arayın."
            : error.status === 403
              ? "Müşteri ekleme yetkiniz yok."
              : "Müşteri bilgilerini kontrol edin.",
        );
        return;
      }
      throw error;
    }
    pendingCustomers.delete(pendingScope);
    setCreateMessage("Müşteri kaydı oluşturuldu.");
    setSearch("");
    await load("");
    setDetail(await readBusinessCustomer(api, businessId, receipt.id));
  }
  const [applied, setApplied] = useState("");
  const [result, setResult] = useState<Awaited<
    ReturnType<typeof listBusinessCustomers>
  > | null>(null);
  const [detail, setDetail] = useState<CustomerDetail | null>(null);
  const [recovery, setRecovery] = useState<Awaited<
    ReturnType<typeof crm.readRecoveryCandidates>
  > | null>(null);
  type LegacyCustomers = Awaited<ReturnType<typeof readAppointmentCustomers>>;
  const [legacy, setLegacy] = useState<LegacyCustomers | null>(null);
  const [legacyCustomer, setLegacyCustomer] = useState<
    LegacyCustomers["items"][number] | null
  >(null);
  const activityAvailable = result !== null && hasCustomerActivity(result);
  const [message, setMessage] = useState("");
  const requestVersion = useRef(0);
  const [loadingList, setLoadingList] = useState(true);
  useEffect(() => {
    const version = ++requestVersion.current;
    void (async () => {
      const [list, direct] = await Promise.allSettled([
        listBusinessCustomers(api, businessId, "", 1),
        initialCustomerId
          ? readBusinessCustomer(api, businessId, initialCustomerId)
          : Promise.resolve(null),
      ]);
      if (version !== requestVersion.current) return;
      if (list.status === "fulfilled") setResult(list.value);
      if (direct.status === "fulfilled" && direct.value)
        setDetail(direct.value);
      if (direct.status === "rejected")
        setMessage("Müşteri kartı alınamadı veya görüntüleme yetkiniz yok.");
      else if (list.status === "rejected")
        setMessage("Müşteri listesi yüklenemedi. Yeniden deneyin.");
      setLoadingList(false);
    })();
    return () => {
      requestVersion.current += 1;
    };
  }, [api, businessId, initialCustomerId]);

  async function load(query: string, page = 1) {
    const version = ++requestVersion.current;
    setMessage("");
    setLoadingList(true);
    try {
      const value = await listBusinessCustomers(api, businessId, query, page);
      if (version !== requestVersion.current) return;
      setApplied(query);
      setLegacy(null);
      setResult(value);
    } catch {
      if (version === requestVersion.current)
        setMessage("Müşteri listesi yüklenemedi. Yeniden deneyin.");
    } finally {
      if (version === requestVersion.current) setLoadingList(false);
    }
  }

  if (legacyCustomer)
    return (
      <>
        {button(
          "Müşteri listesine dön",
          async () => setLegacyCustomer(null),
          true,
        )}
        <Text style={{ fontSize: 20, fontWeight: "700" }}>
          {legacyCustomer.email}
        </Text>
        <LegacyHistory items={legacyCustomer.appointments} />
      </>
    );

  if (detail)
    return (
      <CustomerCard
        key={detail.customer.id}
        api={api}
        businessId={businessId}
        detail={detail}
        refreshProfile={async () =>
          setDetail(
            await readBusinessCustomer(api, businessId, detail.customer.id),
          )
        }
        authScopeKey={authScopeKey}
        pendingNotes={pendingNotes}
        activityAvailable={activityAvailable}
        retailAvailable={result?.retailActivityVersion === 1}
        canReadInventory={canReadInventory}
        onStartVisit={onStartVisit}
        renderRetailSale={renderRetailSale}
        renderRetailCollection={renderRetailCollection}
        button={button}
        back={() => setDetail(null)}
      />
    );

  return (
    <>
      <Text style={{ fontSize: 20, fontWeight: "700" }}>Müşterilerim</Text>
      {button(
        "Geri kazanım adaylarını incele",
        async () => {
          setRecovery(null);
          setRecovery(await crm.readRecoveryCandidates(api, businessId));
        },
        true,
      )}
      {recovery && !recovery.items.length && (
        <Text>Geri kazanım için uygun kayıt bulunamadı.</Text>
      )}
      {recovery?.items.map((item) => (
        <View key={item.id}>
          <Text>
            {item.serviceName} ·{" "}
            {new Date(item.lastVisitAt).toLocaleDateString("tr-TR")}
          </Text>
          {button(
            item.name,
            async () =>
              setDetail(await readBusinessCustomer(api, businessId, item.id)),
            true,
          )}
        </View>
      ))}
      {recovery?.hasMore && (
        <Text>En son ziyarete göre ilk 20 aday gösteriliyor.</Text>
      )}
      {!!createMessage && (
        <Text accessibilityLiveRegion="polite">{createMessage}</Text>
      )}
      {pendingCustomer ? (
        button("Aynı müşteri isteğini yeniden gönder", () =>
          createCustomer(pendingCustomer),
        )
      ) : newCustomer ? (
        <>
          {(
            [
              ["firstName", "Ad", 100],
              ["lastName", "Soyad (isteğe bağlı)", 100],
              ["phone", "Telefon", 26],
              ["email", "E-posta", 254],
            ] as const
          ).map(([field, label, maxLength]) => (
            <ProfileField
              key={field}
              label={label}
              maxLength={maxLength}
              editable={!confirmedCustomer}
              value={newCustomer[field]}
              change={(value) =>
                setNewCustomer({ ...newCustomer, [field]: value })
              }
            />
          ))}
          {button(
            "Vazgeç",
            async () => {
              setNewCustomer(null);
              setConfirmedCustomer(null);
              setCreateMessage("");
            },
            true,
          )}
          {confirmedCustomer
            ? button("Müşteriyi onayla ve ekle", () =>
                createCustomer(confirmedCustomer),
              )
            : button("Müşteri kaydını gözden geçir", async () => {
                try {
                  const command = crm.prepareCustomerCreate(
                    businessId,
                    randomUUID(),
                    newCustomer,
                  );
                  if (command.operation === "CUSTOMER")
                    setConfirmedCustomer(command);
                  setCreateMessage("");
                } catch {
                  setCreateMessage(
                    "Ad gerekli. Soyad ve iletişim isteğe bağlı; girilen iletişim bilgisi geçerli olmalı.",
                  );
                }
              })}
        </>
      ) : (
        button(
          "Müşteri ekle",
          async () => {
            setCreateMessage("");
            setNewCustomer({
              firstName: "",
              lastName: "",
              phone: "",
              email: "",
            });
          },
          true,
        )
      )}

      {input("Ad, soyad, cep telefonu veya e-posta", search, (value) =>
        setSearch(value.slice(0, 100)),
      )}
      {button(
        search.trim() ? "Müşteri ara" : "Müşteri listesini yenile",
        async () => {
          const query = search.trim();
          if (query.length === 1) {
            setMessage("Arama için en az iki karakter girin.");
            return;
          }
          await load(query);
        },
      )}
      {loadingList && (
        <Text accessibilityLiveRegion="polite">Müşteriler yükleniyor…</Text>
      )}
      {!!message && <Text accessibilityRole="alert">{message}</Text>}
      {result && !result.items.length && (
        <Text style={{ color: palette.muted }}>Müşteri kaydı bulunamadı.</Text>
      )}
      {result &&
        !activityAvailable &&
        !legacy &&
        button(
          "Randevulardan müşterileri getir",
          async () =>
            setLegacy(await readAppointmentCustomers(api, businessId, applied)),
          true,
        )}
      {legacy && (
        <View>
          <Text style={{ fontWeight: "700" }}>
            CRM profili bağlanmamış randevu müşterileri
          </Text>
          {legacy.limited && <Text>Arama son 200 randevuyla sınırlı.</Text>}
          {!legacy.items.length && (
            <Text>Eşleşen randevu müşterisi bulunamadı.</Text>
          )}
          {legacy.items.map((item) => (
            <View key={item.id}>
              {button(item.email, async () => setLegacyCustomer(item), true)}
            </View>
          ))}
        </View>
      )}
      {result?.items.map((customer) => (
        <View
          key={customer.id}
          style={{
            flexDirection: "row",
            gap: 12,
            alignItems: "center",
            paddingVertical: 6,
            borderBottomWidth: 1,
            borderColor: palette.border,
          }}
        >
          <Text
            style={{
              color: palette.lavender,
              backgroundColor: palette.raised,
              padding: 12,
              borderRadius: 24,
              fontWeight: "700",
            }}
          >
            {customerLabel(customer)
              .trim()
              .slice(0, 1)
              .toLocaleUpperCase("tr-TR")}
          </Text>
          <View style={{ flex: 1 }}>
            {button(
              customerLabel(customer),
              async () =>
                setDetail(
                  await readBusinessCustomer(api, businessId, customer.id),
                ),
              true,
            )}
          </View>
        </View>
      ))}
      {result &&
        result.page > 1 &&
        button("Önceki sayfa", () => load(applied, result.page - 1), true)}
      {result &&
        result.page < result.pages &&
        button("Sonraki sayfa", () => load(applied, result.page + 1), true)}
    </>
  );
}
