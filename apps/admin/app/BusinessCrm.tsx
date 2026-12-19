"use client";
import { useFirstRead, Glyph } from "./DailyBoard";
import { useEffect, useRef, useState } from "react";
import {
  businessCustomers as crm,
  readCustomerFormulas,
  formulaQuantityLabel,
  type CustomerFormulaPage,
  type MvpApiClient,
} from "@beauty-platform/types";
type Props = {
  api: MvpApiClient;
  businessId: string;
  timezone: string;
  canReadInventory?: boolean;
  onStartVisit?: (customerId: string) => void;
  onStartRetail?: (customerId: string) => void;
  onOpenRetail?: (customerId: string, ticketId: string) => void;
  entry?: { customerId: string; revision: number };
  busy: boolean;
  run: (action: () => Promise<void>) => Promise<void>;
};
const sections: Array<[crm.CustomerActivitySection, string]> = [
  ["appointments", "Randevular"],
  ["services", "Alınan hizmetler"],
  ["payments", "Tahsilat ve iadeler"],
  ["retail", "Perakende satış"],
  ["operations", "Durum geçmişi"],
];
const states: Record<string, string> = {
  PENDING: "Bekliyor",
  CONFIRMED: "Onaylandı",
  CHECKED_IN: "Geldi",
  IN_PROGRESS: "İşlemde",
  COMPLETED: "Tamamlandı",
  CANCELLED: "İptal",
  NO_SHOW: "Gelmedi",
};
const status = (v: string) => states[v] ?? "Bilinmeyen durum";
const label = (c: crm.BusinessCustomer) =>
  [c.firstName, c.lastName].filter(Boolean).join(" ") ||
  c.phone ||
  c.email ||
  c.accountEmail ||
  c.alternateEmail ||
  "Müşteri profili";
function time(value: string, zone: string) {
  try {
    return new Intl.DateTimeFormat("tr-TR", {
      dateStyle: "short",
      timeStyle: "short",
      timeZone: zone,
    }).format(new Date(value));
  } catch {
    return "Tarih doğrulanamadı";
  }
}
function describe(item: crm.CustomerActivityItem, zone: string) {
  if ("ticketId" in item)
    return (
      (item.type === "SALE"
        ? "Adisyon brüt değeri (tahsilat değil)"
        : item.type === "CHARGE"
          ? "Perakende tahsilat"
          : "Perakende iade") +
      " · " +
      crm.customerPaymentAmount(item) +
      " · " +
      time(item.createdAt, zone)
    );
  if ("appointment" in item)
    return (
      item.appointment.service.name +
      " · " +
      (item.fromStatus ? status(item.fromStatus) + " → " : "") +
      status(item.toStatus) +
      " · " +
      time(item.changedAt, zone)
    );
  if ("appointmentId" in item)
    return (
      item.serviceName +
      " · " +
      (item.type === "REFUND" ? "İade" : "Tahsilat") +
      " · " +
      crm.customerPaymentAmount(item) +
      " · " +
      time(item.createdAt, zone)
    );
  return (
    item.service.name +
    " · " +
    status(item.status) +
    " · " +
    time(item.startsAt, zone)
  );
}

function CustomerFormulaHistory({
  api,
  businessId,
  customerId,
  timezone,
  busy,
  run,
}: {
  api: MvpApiClient;
  businessId: string;
  customerId: string;
  timezone: string;
  busy: boolean;
  run: (action: () => Promise<void>) => Promise<void>;
}) {
  const [formulas, setFormulas] = useState<CustomerFormulaPage>();

  async function load(more = false) {
    if (more && !formulas?.nextCursor) return;
    const result = await readCustomerFormulas(
      api,
      businessId,
      customerId,
      more ? (formulas?.nextCursor ?? undefined) : undefined,
    );
    setFormulas((current) =>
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
  }
  return (
    <section aria-label="Müşteri boya formülü geçmişi">
      <button
        type="button"
        disabled={busy}
        onClick={() => void run(() => load())}
      >
        {formulas ? "Boya formüllerini yenile" : "Geçmiş boya formülleri"}
      </button>
      {formulas && (
        <>
          {!formulas.items.length && (
            <p>Bu sayfada renk koduyla onaylanmış formül yok.</p>
          )}
          {formulas.items.map((visit) => (
            <article key={visit.appointmentId}>
              <h4>
                {time(visit.startsAt, timezone)} · {status(visit.status)}
              </h4>
              {visit.staffName && <p>Uzman: {visit.staffName}</p>}
              {visit.correctedAt && (
                <p>Düzeltilmiş formül · {time(visit.correctedAt, timezone)}</p>
              )}
              {visit.services.map((group) => (
                <div key={group.serviceId}>
                  <h5>{group.serviceName}</h5>
                  <ul>
                    {group.items.map((line) => (
                      <li key={line.productId}>
                        {[
                          line.productName,
                          line.brand,
                          line.colorCode ? "Renk " + line.colorCode : undefined,
                          line.sku,
                        ]
                          .filter(Boolean)
                          .join(" · ")}{" "}
                        · {formulaQuantityLabel(line)}
                      </li>
                    ))}
                  </ul>
                </div>
              ))}
            </article>
          ))}
          {!!formulas.nextCursor && (
            <button
              type="button"
              disabled={busy}
              onClick={() => void run(() => load(true))}
            >
              Daha eski formüller
            </button>
          )}
        </>
      )}
    </section>
  );
}
export function BusinessCrm({
  api,
  businessId,
  timezone,
  canReadInventory = false,
  onStartVisit,
  onStartRetail,
  onOpenRetail,
  entry,
  busy: parentBusy,
  run,
}: Props) {
  const [search, setSearch] = useState(""),
    [applied, setApplied] = useState("");
  const [page, setPage] = useState<Awaited<
    ReturnType<typeof crm.listBusinessCustomers>
  > | null>(null);
  const [recovery, setRecovery] = useState<Awaited<
    ReturnType<typeof crm.readRecoveryCandidates>
  > | null>(null);
  const [detail, setDetail] = useState<crm.CustomerDetail | null>(null);
  const [activity, setActivity] = useState<{
    section: crm.CustomerActivitySection;
    items: crm.CustomerActivityItem[];
    nextCursor: string | null;
  } | null>(null);
  const [notes, setNotes] = useState<Awaited<
    ReturnType<typeof crm.readCustomerNotes>
  > | null>(null);
  const [edit, setEdit] = useState<{ id: string; draft: string } | null>(null);
  const [notice, setNotice] = useState("");
  const [nameEdit, setNameEdit] = useState<crm.CustomerNameEdit | null>(null),
    [nameNotice, setNameNotice] = useState("");
  const [contactEdit, setContactEdit] =
      useState<crm.CustomerContactEdit | null>(null),
    [contactNotice, setContactNotice] = useState("");
  const [appointment, setAppointment] =
    useState<crm.CustomerAppointment | null>(null);
  const [newCustomer, setNewCustomer] = useState<crm.NewCustomerDraft | null>(
      null,
    ),
    [newNote, setNewNote] = useState<string | null>(null);
  const [pendingCreate, setPendingCreate] =
      useState<crm.CrmCreateCommand | null>(null),
    [createNotice, setCreateNotice] = useState("");
  const btn = (title: string, action: () => Promise<void>) => (
    <button type="button" disabled={busy} onClick={() => void run(action)}>
      {title}
    </button>
  );
  function clearDetail() {
    setDetail(null);
    setActivity(null);
    setNotes(null);
    setAppointment(null);
    setEdit(null);
    setNotice("");
    setNameEdit(null);
    setNewNote(null);
    setContactEdit(null);
  }
  async function load(query: string, n = 1) {
    clearDetail();
    setPage(null);
    setApplied(query);
    setPage(await crm.listBusinessCustomers(api, businessId, query, n));
  }
  async function open(id: string) {
    clearDetail();
    setDetail(await crm.readBusinessCustomer(api, businessId, id));
  }
  async function history(section: crm.CustomerActivitySection, more = false) {
    if (
      !detail ||
      (more && (!activity?.nextCursor || activity.section !== section))
    )
      return;
    const prior = more ? activity : null;
    setActivity(null);
    setAppointment(null);
    const result = await crm.readCustomerActivity(
      api,
      businessId,
      detail.customer.id,
      section,
      prior?.nextCursor ?? undefined,
    );
    const seen = new Set(prior?.items.map((v) => v.id) ?? []);
    setActivity({
      section,
      items: [
        ...(prior?.items ?? []),
        ...result.items.filter((v) => !seen.has(v.id)),
      ],
      nextCursor: result.nextCursor,
    });
  }
  async function submitCreate(command: crm.CrmCreateCommand) {
    setPendingCreate(command);
    setNewCustomer(null);
    setNewNote(null);
    setNotes(null);
    setEdit(null);
    setCreateNotice(
      "İşlem sonucu doğrulanana kadar aynı istek dışında yeniden kayıt oluşturmayın.",
    );
    const receipt = await crm.postCrmCreate(api, businessId, command);
    setPendingCreate(null);
    setCreateNotice("Kayıt oluşturuldu.");
    if (command.operation === "CUSTOMER") {
      await load("");
      setSearch("");
      await open(receipt.id);
    } else {
      await open(command.customerId);
      setNotes(
        await crm.readCustomerNotes(api, businessId, command.customerId),
      );
    }
  }
  const initial = useFirstRead(() => load(""));
  const busy = parentBusy || initial === "reading";
  const openedEntry = useRef<number | null>(null);
  // Preserve a potentially uncertain CRM write when switching from an agenda
  // visit. Open the scoped profile only after initial read/pending resolution.
  useEffect(() => {
    if (
      !entry ||
      busy ||
      pendingCreate ||
      openedEntry.current === entry.revision
    )
      return;
    openedEntry.current = entry.revision;
    void run(() => open(entry.customerId));
  }, [entry, busy, pendingCreate, run]);
  return (
    <section aria-label="Müşteri yönetimi">
      {initial === "failed" && !page && (
        <p role="alert">
          Müşteriler alınamadı. Bağlantıyı kontrol edip tekrar deneyin.
        </p>
      )}
      {initial === "reading" && <p role="status">Kayıtlar hazırlanıyor…</p>}
      <div className="oz-kicker">
        <Glyph name="people" />
        Müşteri ilişkileri
      </div>
      <h3>Müşterilerim</h3>
      <article aria-labelledby="business-recovery-heading">
        <h4 id="business-recovery-heading" tabIndex={-1}>
          Müşteri geri kazanımı
        </h4>
        {btn("Adayları incele", async () => {
          setRecovery(null);
          setRecovery(await crm.readRecoveryCandidates(api, businessId));
        })}
        {recovery && (
          <>
            {!recovery.items.length && (
              <p>Geri kazanım için uygun kayıt bulunamadı.</p>
            )}
            {recovery.items.map((item) => (
              <div key={item.id}>
                <p>
                  {item.name} · {item.serviceName} ·{" "}
                  {time(item.lastVisitAt, timezone)}
                </p>
                {btn("Müşteri kartını aç", () => open(item.id))}
              </div>
            ))}
            {recovery.hasMore && (
              <p>En son ziyarete göre ilk 20 aday gösteriliyor.</p>
            )}
          </>
        )}
      </article>
      <p>
        Yalnızca seçilen işletmeye ait kayıtlar. Finans ve işlem geçmişi
        sunucudaki ek yetkilere tabidir.
      </p>
      <label>
        Ad, soyad, telefon veya e-posta
        <input
          maxLength={100}
          type="search"
          enterKeyHint="search"
          onKeyDown={(e) => {
            if (e.key === "Enter" && !e.nativeEvent.isComposing && !busy) {
              e.preventDefault();
              void run(() => load(search.trim()));
            }
          }}
          value={search}
          disabled={busy}
          onChange={(e) => {
            setSearch(e.target.value);
            setPage(null);
            clearDetail();
          }}
        />
      </label>
      {nameNotice && <p role="status">{nameNotice}</p>}
      {contactNotice && <p role="status">{contactNotice}</p>}
      {createNotice && <p role="status">{createNotice}</p>}
      {pendingCreate && (
        <article>
          <p>
            Sonucu doğrulanmamış{" "}
            {pendingCreate.operation === "CUSTOMER" ? "müşteri" : "not"} kaydı.
            Aynı işlem kimliğiyle tekrar kontrol edilebilir.
          </p>
          {btn("Aynı istekle sonucu doğrula", () =>
            submitCreate(pendingCreate),
          )}
          <button
            type="button"
            disabled={busy}
            onClick={() => {
              if (
                window.confirm(
                  "Kayıt tamamlanmış olabilir. Yeni kayıt oluşturmadan önce mevcut kayıtları kontrol edeceğinizi onaylıyor musunuz?",
                )
              ) {
                setPendingCreate(null);
                setCreateNotice(
                  "Mevcut müşteri ve not kayıtlarını kontrol edin.",
                );
              }
            }}
          >
            Bekleyen işlem ekranını kapat
          </button>
        </article>
      )}
      {!newCustomer && !pendingCreate && (
        <button
          type="button"
          disabled={busy}
          onClick={() => {
            clearDetail();
            setNewCustomer({
              firstName: "",
              lastName: "",
              phone: "",
              email: "",
            });
          }}
        >
          Yeni müşteri oluştur
        </button>
      )}
      {newCustomer && !pendingCreate && (
        <article>
          <h4>Yeni müşteri</h4>
          <label>
            Ad
            <input
              maxLength={100}
              disabled={busy}
              value={newCustomer.firstName}
              onChange={(e) =>
                setNewCustomer({ ...newCustomer, firstName: e.target.value })
              }
            />
          </label>
          <label>
            Soyad
            <input
              maxLength={100}
              disabled={busy}
              value={newCustomer.lastName}
              onChange={(e) =>
                setNewCustomer({ ...newCustomer, lastName: e.target.value })
              }
            />
          </label>
          <label>
            Telefon
            <input
              type="tel"
              maxLength={26}
              disabled={busy}
              value={newCustomer.phone}
              onChange={(e) =>
                setNewCustomer({ ...newCustomer, phone: e.target.value })
              }
            />
          </label>
          <label>
            E-posta
            <input
              type="email"
              maxLength={254}
              disabled={busy}
              value={newCustomer.email}
              onChange={(e) =>
                setNewCustomer({ ...newCustomer, email: e.target.value })
              }
            />
          </label>
          <p>
            Yalnız ad ile işletme CRM kaydı oluşturabilirsiniz. Soyad ve
            iletişim isteğe bağlıdır; pazarlama izni veya platform hesabı
            açılmaz.
          </p>
          <button
            type="button"
            disabled={busy}
            onClick={() => setNewCustomer(null)}
          >
            Vazgeç
          </button>
          {btn("Müşteri kaydını onayla", async () => {
            const command = crm.prepareCustomerCreate(
              businessId,
              crypto.randomUUID(),
              newCustomer,
            );
            if (window.confirm("Yeni işletme müşteri kaydı oluşturulsun mu?"))
              await submitCreate(command);
          })}
        </article>
      )}
      {btn(
        search.trim()
          ? "Müşteri ara"
          : page
            ? "Listeyi yenile"
            : "Listeyi tekrar al",
        () => load(search.trim()),
      )}
      {page && !detail && (
        <>
          {!page.items.length && (
            <div role="status">
              Müşteri bulunamadı.{" "}
              {search.trim() &&
                btn("Tüm müşterileri göster", async () => {
                  setSearch("");
                  clearDetail();
                  await load("");
                })}
            </div>
          )}
          <div className="oz-directory">
            {page.items.map((c) => (
              <article key={c.id}>
                <span className="oz-initial">
                  {label(c).trim().slice(0, 1).toLocaleUpperCase("tr-TR")}
                </span>
                <h4>{label(c)}</h4>
                {c.phone && <p>{c.phone}</p>}
                {c.fullSalonSource && (
                  <p>
                    Full Salon · {c.fullSalonSource.rowNumber}. kaynak satırı
                    {!c.phone && c.fullSalonSource.originalPhone
                      ? " · Kaynak telefon (inceleme): " +
                        c.fullSalonSource.originalPhone
                      : ""}
                  </p>
                )}
                {btn("Müşteri kartını aç", () => open(c.id))}
              </article>
            ))}
          </div>
          <p>
            Sayfa {page.page} / {Math.max(page.pages, 1)}
          </p>
          {page.page > 1 &&
            btn("Önceki sayfa", () => load(applied, page.page - 1))}
          {page.page < page.pages &&
            btn("Sonraki sayfa", () => load(applied, page.page + 1))}
        </>
      )}
      {detail && (
        <>
          <button type="button" disabled={busy} onClick={clearDetail}>
            Müşteri listesine dön
          </button>
          <div className="oz-crm-profile">
            <span className="oz-initial" aria-hidden="true">
              {label(detail.customer)
                .trim()
                .slice(0, 1)
                .toLocaleUpperCase("tr-TR")}
            </span>
            <div>
              <h3>{label(detail.customer)}</h3>
              <p>
                {[detail.customer.phone, detail.customer.email]
                  .filter(Boolean)
                  .join(" · ") || "İletişim bilgisi kayıtlı değil"}
              </p>
            </div>
          </div>
          {onStartRetail && (
            <button
              type="button"
              disabled={busy}
              onClick={() => onStartRetail(detail.customer.id)}
            >
              Ürün adisyonu aç
            </button>
          )}
          {onStartVisit && (
            <button
              type="button"
              disabled={busy}
              onClick={() => onStartVisit(detail.customer.id)}
            >
              Yeni ziyaret / adisyon hazırlığı
            </button>
          )}
          <div className="oz-crm-stats">
            <div>
              <small>Tamamlanan</small>
              <strong>{detail.summary.completedAppointments}</strong>
            </div>
            <div>
              <small>Yaklaşan</small>
              <strong>{detail.summary.upcomingAppointments}</strong>
            </div>
            {detail.summary.lastVisitAt && (
              <div>
                <small>Son ziyaret</small>
                <strong>{time(detail.summary.lastVisitAt, timezone)}</strong>
              </div>
            )}
            {detail.summary.nextAppointmentAt && (
              <div>
                <small>Sonraki randevu</small>
                <strong>
                  {time(detail.summary.nextAppointmentAt, timezone)}
                </strong>
              </div>
            )}
          </div>
          {detail.customer.updatedAt && !nameEdit && (
            <button
              type="button"
              disabled={busy}
              onClick={() => {
                setContactEdit(null);
                setNameNotice("");
                setNameEdit({
                  firstName: detail.customer.firstName ?? "",
                  lastName: detail.customer.lastName ?? "",
                });
              }}
            >
              Müşteri adını düzenle
            </button>
          )}
          {nameEdit && (
            <article>
              <label>
                Ad
                <input
                  maxLength={100}
                  disabled={busy}
                  value={nameEdit.firstName}
                  onChange={(e) =>
                    setNameEdit({ ...nameEdit, firstName: e.target.value })
                  }
                />
              </label>
              <label>
                Soyad
                <input
                  maxLength={100}
                  disabled={busy}
                  value={nameEdit.lastName}
                  onChange={(e) =>
                    setNameEdit({ ...nameEdit, lastName: e.target.value })
                  }
                />
              </label>
              <p>
                Yalnızca işletme müşteri adı değişir. Hesap kimliği, e-posta ve
                izinler değişmez.
              </p>
              <button
                type="button"
                disabled={busy || !nameEdit.firstName.trim()}
                onClick={() => {
                  if (
                    !window.confirm("Müşteri adı ve soyadı değiştirilsin mi?")
                  )
                    return;
                  const customer = detail.customer,
                    draft = nameEdit;
                  void run(async () => {
                    clearDetail();
                    setPage(null);
                    setNameNotice(
                      "Sonuç doğrulanana kadar müşteri listesini yeniden yükleyin.",
                    );
                    await crm.reviseCustomerName(
                      api,
                      businessId,
                      customer,
                      draft,
                    );
                    await load(applied);
                    await open(customer.id);
                    setNameNotice(
                      "Müşteri adı kaydedildi; liste ve profil yenilendi.",
                    );
                  });
                }}
              >
                Ad değişikliğini onayla
              </button>
              <button
                type="button"
                disabled={busy}
                onClick={() => setNameEdit(null)}
              >
                Vazgeç
              </button>
            </article>
          )}
          {detail.customer.updatedAt && !contactEdit && (
            <button
              type="button"
              disabled={busy || !!pendingCreate}
              onClick={() => {
                setNameEdit(null);
                setContactNotice("");
                setContactEdit({
                  phone: detail.customer.phone ?? "",
                  email: detail.customer.email ?? "",
                  alternateEmail: detail.customer.alternateEmail ?? "",
                });
              }}
            >
              İletişim bilgilerini düzenle
            </button>
          )}
          {contactEdit && (
            <article>
              <h5>İşletme müşteri iletişim bilgileri</h5>
              <label>
                Telefon
                <input
                  type="tel"
                  maxLength={26}
                  disabled={busy}
                  value={contactEdit.phone}
                  onChange={(e) =>
                    setContactEdit({ ...contactEdit, phone: e.target.value })
                  }
                />
              </label>
              <label>
                E-posta
                <input
                  type="email"
                  maxLength={254}
                  disabled={busy}
                  value={contactEdit.email}
                  onChange={(e) =>
                    setContactEdit({ ...contactEdit, email: e.target.value })
                  }
                />
              </label>
              <label>
                Alternatif e-posta
                <input
                  type="email"
                  maxLength={254}
                  disabled={busy}
                  value={contactEdit.alternateEmail}
                  onChange={(e) =>
                    setContactEdit({
                      ...contactEdit,
                      alternateEmail: e.target.value,
                    })
                  }
                />
              </label>
              <p>
                Boş alan ilgili işletme iletişim kaydını kaldırır. Hesap
                e-postası, hesap kimliği ve izinler değişmez. Aktif iletişim
                izni varsa önce izinlerin gözden geçirilmesi gerekir.
              </p>
              <button
                type="button"
                disabled={busy}
                onClick={() => setContactEdit(null)}
              >
                Vazgeç
              </button>
              <button
                type="button"
                disabled={busy || !!pendingCreate}
                onClick={() =>
                  void run(async () => {
                    const customer = detail.customer,
                      draft = contactEdit;
                    crm.prepareContactEdit(draft);
                    if (
                      !window.confirm(
                        "Seçilen müşterinin işletme iletişim bilgileri değiştirilsin mi?",
                      )
                    )
                      return;
                    clearDetail();
                    setPage(null);
                    setContactNotice(
                      "Sonuç doğrulanana kadar müşteri listesini yeniden yükleyin; otomatik tekrar yapılmaz.",
                    );
                    await crm.reviseCustomerContact(
                      api,
                      businessId,
                      customer,
                      draft,
                    );
                    await load(applied);
                    await open(customer.id);
                    setContactNotice(
                      "İletişim bilgileri kaydedildi; müşteri kartı yenilendi.",
                    );
                  })
                }
              >
                İletişim değişikliğini onayla
              </button>
            </article>
          )}
          <dl>
            <dt>Telefon</dt>
            <dd>{detail.customer.phone ?? "—"}</dd>
            <dt>E-posta</dt>
            <dd>{detail.customer.email ?? "—"}</dd>
            <dt>Hesap e-postası</dt>
            <dd>{detail.customer.accountEmail ?? "—"}</dd>
            <dt>Alternatif e-posta</dt>
            <dd>{detail.customer.alternateEmail ?? "—"}</dd>
            {detail.customer.fullSalonSource && (
              <>
                <dt>Full Salon kaynak kaydı</dt>
                <dd>
                  {detail.customer.fullSalonSource.rowNumber}. satır
                  {detail.customer.fullSalonSource.fileNo
                    ? " · Dosya: " + detail.customer.fullSalonSource.fileNo
                    : ""}
                </dd>
                {detail.customer.fullSalonSource.contactReview && (
                  <>
                    <dt>Kaynak iletişim (doğrulanmadı)</dt>
                    <dd>
                      {[
                        detail.customer.fullSalonSource.originalPhone,
                        detail.customer.fullSalonSource.originalEmail,
                      ]
                        .filter(Boolean)
                        .join(" · ") || "—"}
                    </dd>
                  </>
                )}
              </>
            )}
          </dl>
          {!!detail.customer.tags?.length && (
            <p>
              Etiketler:{" "}
              {detail.customer.tags.map((t) => t.tag.name).join(", ")}
            </p>
          )}
          {detail.customer.notes && <p>Profil notu: {detail.customer.notes}</p>}
          {canReadInventory && (
            <CustomerFormulaHistory
              key={`${businessId}:${detail.customer.id}`}
              api={api}
              businessId={businessId}
              customerId={detail.customer.id}
              timezone={timezone}
              busy={busy}
              run={run}
            />
          )}
          {detail.summary.completedValuesByCurrency?.map((v) => (
            <p key={v.currency}>
              Tamamlanan randevu değeri (tahsilat değil):{" "}
              {v.completedAppointmentValue ?? "—"} {v.currency}
            </p>
          ))}
          {btn("Müşteri notlarını yükle", async () => {
            setNotes(null);
            setEdit(null);
            setNotice("");
            setNotes(
              await crm.readCustomerNotes(api, businessId, detail.customer.id),
            );
          })}
          {notice && <p role="status">{notice}</p>}
          {newNote === null && !pendingCreate && (
            <button
              type="button"
              disabled={busy}
              onClick={() => {
                setEdit(null);
                setNewNote("");
              }}
            >
              Müşteri notu ekle
            </button>
          )}
          {newNote !== null && !pendingCreate && (
            <article>
              <label>
                Yeni müşteri notu
                <textarea
                  maxLength={2000}
                  disabled={busy}
                  value={newNote}
                  onChange={(e) => setNewNote(e.target.value)}
                />
              </label>
              <button
                type="button"
                disabled={busy}
                onClick={() => setNewNote(null)}
              >
                Vazgeç
              </button>
              <button
                type="button"
                disabled={busy || !newNote.trim()}
                onClick={() =>
                  void run(async () => {
                    const command = crm.prepareNoteCreate(
                      businessId,
                      detail.customer.id,
                      crypto.randomUUID(),
                      newNote,
                    );
                    if (
                      window.confirm("Seçilen müşteri kartına not eklensin mi?")
                    )
                      await submitCreate(command);
                  })
                }
              >
                Notu onayla ve ekle
              </button>
            </article>
          )}
          {notes && (
            <>
              {!notes.length && <p>Not bulunamadı.</p>}
              {notes.map((n) => (
                <article key={n.id}>
                  <p>{n.content}</p>
                  <small>{time(n.createdAt, timezone)}</small>
                  {n.updatedAt && (
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => {
                        setNotice("");
                        setEdit({ id: n.id, draft: n.content });
                      }}
                    >
                      Notu düzenle
                    </button>
                  )}
                  {edit?.id === n.id && (
                    <>
                      <label>
                        Yeni not
                        <textarea
                          maxLength={2000}
                          disabled={busy}
                          value={edit.draft}
                          onChange={(e) =>
                            setEdit({ id: n.id, draft: e.target.value })
                          }
                        />
                      </label>
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() => setEdit(null)}
                      >
                        Vazgeç
                      </button>
                      <button
                        type="button"
                        disabled={
                          busy ||
                          !edit.draft.trim() ||
                          edit.draft.trim() === n.content
                        }
                        onClick={() => {
                          const draft = edit.draft;
                          const customerId = detail.customer.id;
                          if (
                            !window.confirm(
                              "Seçili müşterinin bu notu değiştirilsin mi?",
                            )
                          )
                            return;
                          void run(async () => {
                            setEdit(null);
                            setNotes(null);
                            setNotice(
                              "Sonuç doğrulanana kadar notları yeniden yükleyin; otomatik tekrar yapılmaz.",
                            );
                            await crm.reviseCustomerNote(
                              api,
                              businessId,
                              customerId,
                              n,
                              draft,
                            );
                            setNotice("Not değişikliği kaydedildi.");
                            setNotes(
                              await crm.readCustomerNotes(
                                api,
                                businessId,
                                customerId,
                              ),
                            );
                          });
                        }}
                      >
                        Değişikliği onayla ve kaydet
                      </button>
                    </>
                  )}
                </article>
              ))}
            </>
          )}
          {page && crm.hasCustomerActivity(page) ? (
            sections
              .filter(
                ([key]) => key !== "retail" || page.retailActivityVersion === 1,
              )
              .map(([key, title]) => (
                <button
                  key={key}
                  type="button"
                  disabled={busy}
                  aria-pressed={activity?.section === key}
                  onClick={() => void run(() => history(key))}
                >
                  {title}
                </button>
              ))
          ) : (
            <>
              <h4>Son randevular</h4>
              {detail.recentAppointments?.map((r) => (
                <p key={r.id}>
                  {r.service.name} · {status(r.status)} ·{" "}
                  {time(r.startsAt, timezone)}
                </p>
              ))}
            </>
          )}
          {activity && (
            <>
              {!activity.items.length && <p>Bu geçmişte kayıt bulunamadı.</p>}
              {activity.items.map((item) => (
                <article key={item.id}>
                  <p>{describe(item, timezone)}</p>
                  {"ticketId" in item
                    ? onOpenRetail &&
                      btn("Adisyon ve tahsilatı aç", async () =>
                        onOpenRetail(detail.customer.id, item.ticketId),
                      )
                    : btn("Randevu ayrıntısını aç", async () => {
                        setAppointment(null);
                        const id =
                          "appointment" in item
                            ? item.appointment.id
                            : "appointmentId" in item
                              ? item.appointmentId
                              : item.id;
                        setAppointment(
                          await crm.readCustomerAppointment(
                            api,
                            businessId,
                            detail.customer.id,
                            id,
                          ),
                        );
                      })}
                </article>
              ))}
              {activity.nextCursor &&
                btn("Daha eski kayıtlar", () =>
                  history(activity.section, true),
                )}
            </>
          )}
          {appointment && (
            <article>
              <h4>{appointment.service.name}</h4>
              <p>
                {status(appointment.status)} ·{" "}
                {time(appointment.startsAt, timezone)} –{" "}
                {time(appointment.endsAt, timezone)}
              </p>
              <p>
                {appointment.location?.name ?? "Konum belirtilmedi"} ·{" "}
                {appointment.staff?.displayName ?? "Uzman belirtilmedi"}
              </p>
              <p>
                Randevu bedeli: {appointment.price} {appointment.currency}
              </p>
              <button
                type="button"
                disabled={busy}
                onClick={() => setAppointment(null)}
              >
                Ayrıntıyı kapat
              </button>
            </article>
          )}
        </>
      )}
    </section>
  );
}
