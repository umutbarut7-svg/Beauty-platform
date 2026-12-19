"use client";
import {
  VisualPermissionCenter,
  type VisualPrivacyOperation,
} from "./VisualPermissionCenter";
import { PrivateCarePanel, type CareSuggestion } from "./PrivateCarePanel";
import { PassportTimeline } from "./PassportTimeline";
import { ExpertReviewPanel } from "./ExpertReviewPanel";
import { VisualReportHistory } from "./VisualReportHistory";
import { PassportVisualComparison } from "./PassportVisualComparison";
import { ProductOrders } from "../ProductOrders";
import { CustomerNotifications } from "./CustomerNotifications";
import type { CustomerAssistantEntry } from "./CustomerAssistant";
import { CustomerBooking, type CustomerBookingOffer } from "./CustomerBooking";
import { AppointmentConversation } from "./AppointmentConversation";
import { useEffect, useRef, useState } from "react";
import { CustomerDemands } from "./CustomerDemands";
import { LaunchInterestPanel } from "./LaunchInterestPanel";
import {
  ApiError,
  activeWindow,
  scheduleVisualExpiry,
  appointmentMessaging,
  MvpApiClient,
  googlePlaces,
  campaignLinks,
  customerPanel as c,
  customerAssistant,
  parsePassportPage,
  appendPassportPage,
  historicalBookingTarget,
  readPublishedBooking,
  sharedBookingEnabled,
  type OrzellShareTarget,
  type MvpCatalog,
  type MvpResult,
} from "@beauty-platform/types";
function VisitRating({
  booking,
  busy,
  submit,
}: {
  booking: c.OwnBooking;
  busy: boolean;
  submit: (score: number) => void;
}) {
  const [score, pick] = useState(0);
  const google = booking.googleRating;
  return (
    <>
      {google && (
        <p>
          {googlePlaces.googleRatingLabel(google)}{" "}
          {google.writeUrl && (
            <a href={google.writeUrl} target="_blank" rel="noopener noreferrer">
              Google’da değerlendir ↗
            </a>
          )}
        </p>
      )}
      {booking.staffName && booking.staffId && (
        <div>
          <strong>{booking.staffName} · Uzman değerlendirmesi</strong>
          {booking.staffScore ? (
            <p>Puanınız: {booking.staffScore}/5</p>
          ) : (
            <>
              <div style={{ display: "flex", flexWrap: "wrap" }}>
                {[1, 2, 3, 4, 5].map((n) => (
                  <button
                    type="button"
                    key={n}
                    disabled={busy}
                    aria-pressed={score === n}
                    aria-label={n + " yıldız"}
                    onClick={() => pick(n)}
                    style={{
                      minWidth: 44,
                      minHeight: 44,
                      fontSize: 24,
                      padding: 4,
                    }}
                  >
                    {n <= score ? "★" : "☆"}
                  </button>
                ))}
              </div>
              {score > 0 && (
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => submit(score)}
                >
                  Uzman puanını gönder · {score}/5
                </button>
              )}
            </>
          )}
        </div>
      )}
    </>
  );
}
const labels = {
  PENDING: "İşletme onayı bekleniyor",
  CONFIRMED: "Onaylandı",
  CHECKED_IN: "Giriş yapıldı",
  IN_PROGRESS: "Hizmet devam ediyor",
  COMPLETED: "Tamamlandı",
  CANCELLED: "İptal edildi",
  NO_SHOW: "Gelmedi",
};
const outcomes = {
  SATISFIED: "Memnun kaldım",
  UNSATISFIED: "Memnun kalmadım",
  UNSURE: "Kararsızım",
} as const;
type Outcome = keyof typeof outcomes;
const customerSections = [
  ["yeni-randevu", "Yeni randevu"],
  ["randevularim", "Randevularım"],
  ["beauty-passport", "Beauty Passport"],
  ["bagli-isletmeler", "Bağlı işletmelerim"],
  ["bakim-asistani", "Kişisel asistan"],
  ["bildirimler", "Bildirimler"],
  ["hizmet-taleplerim", "Hizmet taleplerim"],
  ["yayin-ve-referanslar", "Bekleme listesi ve referanslar"],
] as const;
export function CustomerPanel({
  apiBase,
  bookingSetting,
  discoveryEnabled,
  referralOrigin,
  appointmentMessagingEnabled = false,
}: {
  apiBase: string;
  referralOrigin?: string | null;
  appointmentMessagingEnabled?: boolean;
  bookingSetting?: string;
  discoveryEnabled: boolean;
}) {
  const [api] = useState(() => new MvpApiClient(apiBase)),
    [actor, setActor] = useState(""),
    [mode, setMode] = useState<"login" | "register">("login"),
    [email, setEmail] = useState(""),
    [password, setPassword] = useState("");
  const [bookings, setBookings] = useState<Awaited<
      ReturnType<typeof c.readOwnBookings>
    > | null>(null),
    [passport, setPassport] = useState<ReturnType<
      typeof parsePassportPage
    > | null>(null);
  const [selection, setSelection] = useState<c.OwnBooking | null>(null),
    [result, setResult] = useState<MvpResult | null>(null),
    [outcome, setOutcome] = useState<Outcome | "">(""),
    [notice, setNotice] = useState(""),
    [busy, setBusy] = useState(false);
  const [privacyRevision, setPrivacyRevision] = useState(0);
  const [careSuggestion, setCareSuggestion] = useState<CareSuggestion>();
  useEffect(() => {
    if (!careSuggestion) return;
    const clear = () => setCareSuggestion(undefined);
    const hide = () => {
      if (document.hidden) clear();
    };
    document.addEventListener("visibilitychange", hide);
    window.addEventListener("pagehide", clear);
    const cancel = scheduleVisualExpiry(careSuggestion.expiresAt, clear);
    return () => {
      cancel();
      document.removeEventListener("visibilitychange", hide);
      window.removeEventListener("pagehide", clear);
    };
  }, [careSuggestion]);
  function openCareSuggestion(suggestion: CareSuggestion) {
    if (
      !activeWindow(suggestion.expiresAt) ||
      !suggestion.step.trim() ||
      suggestion.step.length > 220
    )
      return;
    setCareSuggestion(suggestion);
    requestAnimationFrame(() =>
      document.getElementById("private-care-calendar")?.focus(),
    );
  }
  const privacyOperation: VisualPrivacyOperation = async (action) => {
    setPrivacyRevision((revision) => revision + 1);
    setCareSuggestion(undefined);
    setNotice("Görsel erişim kapatılıyor; izin durumu doğrulanıyor.");
    setNotice(await action());
  };
  const [shop, setShop] = useState<{ id: string; name: string } | null>(null);
  const lock = useRef(false);
  const accountNavigation = useRef<HTMLElement>(null);
  useEffect(() => {
    if (!actor) return;
    if (shop) document.getElementById("randevularim")?.focus();
    else if (window.location.hash === "#hizmet-taleplerim")
      document.getElementById("hizmet-taleplerim")?.focus();
    else accountNavigation.current?.focus();
  }, [actor, shop]);
  const [assistantEntry, setAssistantEntry] =
    useState<CustomerAssistantEntry>();
  const [bookingOffer, setBookingOffer] = useState<
    (CustomerBookingOffer & { revision: number }) | null
  >(null);
  const [demandSeed, setDemandSeed] = useState<{
    service: string;
    city: string;
    revision: number;
  } | null>(null);
  useEffect(() => {
    if (demandSeed) document.getElementById("hizmet-taleplerim")?.focus();
  }, [demandSeed]);
  function openBookingOffer(offer: CustomerBookingOffer) {
    setBookingOffer((prior) => ({
      ...offer,
      revision: (prior?.revision ?? 0) + 1,
    }));
  }
  function rebook(target: OrzellShareTarget | null) {
    if (!target || !sharedBookingEnabled(bookingSetting, target)) return null;
    return (
      <>
        {btn(
          target.professionalId
            ? "Aynı uzmanla tekrar randevu"
            : "Tekrar randevu al",
          () => openHistoricalBooking(target),
        )}
        {target.professionalId &&
          btn("Diğer uzmanları gör", () =>
            openHistoricalBooking({
              businessId: target.businessId,
              serviceId: target.serviceId,
            }),
          )}
      </>
    );
  }
  async function openHistoricalBooking(target: OrzellShareTarget) {
    const service = await readPublishedBooking(api, target);
    if (!service) {
      setNotice("Bu hizmet veya uzman şu anda rezervasyona açık değil.");
      return;
    }
    openBookingOffer({ target, service });
  }
  useEffect(() => {
    if (assistantEntry) document.getElementById("bakim-asistani")?.focus();
  }, [assistantEntry]);
  async function openPassportAssistant(businessId: string) {
    const choices = await customerAssistant.readChoices(api, actor);
    if (!choices.some((choice) => choice.businessId === businessId)) {
      setNotice("Bu işletme için hesaba bağlı bakım asistanı kullanılamıyor.");
      return;
    }
    setAssistantEntry((previous) => ({
      choices,
      businessId,
      revision: (previous?.revision ?? 0) + 1,
    }));
  }
  function clearDetail() {
    setSelection(null);
    setResult(null);
    setOutcome("");
  }
  function clear() {
    setShop(null);
    setActor("");
    setBookings(null);
    setPassport(null);
    setCareSuggestion(undefined);
    setAssistantEntry(undefined);
    setBookingOffer(null);
    setDemandSeed(null);
    clearDetail();
    setPassword("");
  }
  async function run(fn: () => Promise<void>) {
    if (lock.current) return;
    lock.current = true;
    setBusy(true);
    setNotice("");
    try {
      await fn();
    } catch (e) {
      if (e instanceof ApiError && e.status === 401) {
        api.clear();
        clear();
      }
      setNotice(
        e instanceof ApiError
          ? e.message
          : "İşlem doğrulanamadı. Yeni işlem göndermeden önce kayıtlarınızı yenileyin.",
      );
    } finally {
      lock.current = false;
      setBusy(false);
    }
  }
  async function loadBookings(more = false) {
    const prior = more ? bookings : null;
    if (more && !prior?.nextCursor) return;
    const next = await c.readOwnBookings(
      api,
      actor,
      prior?.nextCursor ?? undefined,
    );
    const ids = new Set(prior?.items.map((x) => x.id) ?? []);
    if (
      prior &&
      (next.nextCursor === prior.nextCursor ||
        next.items.some((x) => ids.has(x.id)))
    )
      throw new Error("Booking list changed");
    if (!more) clearDetail();
    setBookings({ ...next, items: [...(prior?.items ?? []), ...next.items] });
  }
  async function loadPassport(more = false) {
    const prior = more ? passport : null;
    if (more && !prior?.nextCursor) return;
    const next = parsePassportPage(
      await api.request<unknown>(
        "/mvp/v1/passport" +
          (prior?.nextCursor
            ? "?after=" + encodeURIComponent(prior.nextCursor)
            : ""),
      ),
    );
    setPassport(
      prior?.nextCursor
        ? appendPassportPage(prior.items, next, prior.nextCursor)
        : next,
    );
  }
  const btn = (text: string, fn: () => Promise<void>) => (
    <button type="button" disabled={busy} onClick={() => void run(fn)}>
      {text}
    </button>
  );
  return (
    <div className="customer-panel">
      {!actor ? (
        <form
          className="customer-login"
          aria-labelledby="customer-login-title"
          onSubmit={(e) => {
            e.preventDefault();
            void run(async () => {
              clear();
              try {
                const user = await api.signIn(mode, email, password);
                if (
                  user.role !== "CUSTOMER" ||
                  typeof user.id !== "string" ||
                  !/^[A-Za-z0-9_-]{1,64}$/.test(user.id)
                ) {
                  await api.logout();
                  throw new Error("Customer account required");
                }
                setActor(user.id);
                const id = new URLSearchParams(window.location.search).get(
                  "shop",
                );
                if (
                  discoveryEnabled &&
                  id &&
                  /^[A-Za-z0-9_-]{1,64}$/.test(id)
                ) {
                  const catalog = await api.request<MvpCatalog>(
                    "/mvp/v1/catalog/" + id,
                  );
                  if (
                    catalog.id === id &&
                    catalog.inventoryAvailable &&
                    catalog.name
                  )
                    setShop({ id, name: catalog.name });
                  else setNotice("Bu işletmenin mağazası şu anda kapalı.");
                }
              } finally {
                setPassword("");
              }
            });
          }}
        >
          <h2 id="customer-login-title">
            {mode === "login" ? "Müşteri girişi" : "Müşteri hesabı oluştur"}
          </h2>
          <label>
            E-posta
            <input
              type="email"
              name="email"
              required
              autoComplete="username"
              value={email}
              disabled={busy}
              onChange={(e) => setEmail(e.target.value)}
            />
          </label>
          <label>
            Parola
            <input
              type="password"
              name="password"
              required
              minLength={mode === "register" ? 12 : 1}
              autoComplete={
                mode === "register" ? "new-password" : "current-password"
              }
              value={password}
              disabled={busy}
              onChange={(e) => setPassword(e.target.value)}
            />
          </label>
          <button disabled={busy}>
            {mode === "login" ? "Giriş yap" : "Hesap oluştur"}
          </button>
          <button
            className="customer-secondary"
            type="button"
            disabled={busy}
            onClick={() => {
              setMode(mode === "login" ? "register" : "login");
              setPassword("");
              setNotice("");
            }}
          >
            {mode === "login"
              ? "Yeni müşteri hesabı"
              : "Mevcut hesabımla giriş"}
          </button>
          {discoveryEnabled && (
            <p>
              <a href="/discover">İşletme, hizmet ve uzman keşfet</a>
            </p>
          )}
          {busy && <p role="status">İşleniyor…</p>}
          {notice && <p role="alert">{notice}</p>}
        </form>
      ) : (
        <div className="customer-dashboard">
          <aside className="customer-sidebar">
            <nav
              aria-label="Hesap bölümleri"
              ref={accountNavigation}
              tabIndex={-1}
            >
              <ul>
                {discoveryEnabled && (
                  <li>
                    <a href="/discover">
                      <span aria-hidden="true">◇ </span>Hizmet ve uzman bul
                    </a>
                  </li>
                )}
                {customerSections.map(([id, label]) => (
                  <li key={id}>
                    <a
                      href={`#${id}`}
                      onClick={() => {
                        if (id === "randevularim" && !bookings)
                          void run(() => loadBookings());
                        if (id === "beauty-passport" && !passport)
                          void run(() => loadPassport());
                      }}
                    >
                      {label}
                    </a>
                  </li>
                ))}
              </ul>
            </nav>
            {btn("Çıkış yap", async () => {
              clear();
              await api.logout();
            })}
            <p>Sayfa yenilendiğinde yeniden giriş gerekir.</p>
          </aside>
          <div className="customer-dashboard-content">
            {(busy || notice) && (
              <div className="customer-feedback">
                {busy && <p role="status">İşleniyor…</p>}
                {notice && <p role="alert">{notice}</p>}
              </div>
            )}
            <CustomerBooking
              key={actor + ":booking"}
              api={api}
              busy={busy}
              run={run}
              onBookingsChanged={() => run(() => loadBookings())}
              onExpired={clear}
              actorId={actor}
              bookingSetting={bookingSetting}
              discoveryEnabled={discoveryEnabled}
              bookings={bookings?.items ?? []}
              assistantEntry={assistantEntry}
              passport={passport?.items ?? []}
              publication={bookingOffer}
              onPublication={openBookingOffer}
              onSaveDemand={(selection) =>
                setDemandSeed((previous) => ({
                  ...selection,
                  revision: (previous?.revision ?? 0) + 1,
                }))
              }
            />
            <section
              id="randevularim"
              tabIndex={-1}
              aria-labelledby="customer-bookings-heading"
            >
              <h2 id="customer-bookings-heading">Randevularım</h2>
              {shop ? (
                <>
                  <h3>{shop.name}</h3>
                  <ProductOrders
                    key={actor + ":" + shop.id}
                    api={api}
                    mode="shop"
                    businessId={shop.id}
                    run={run}
                    busy={busy}
                  />
                </>
              ) : (
                <ProductOrders
                  key={actor}
                  api={api}
                  mode="history"
                  run={run}
                  busy={busy}
                />
              )}
              {btn(
                bookings ? "Randevularımı yenile" : "Randevularımı göster",
                () => loadBookings(),
              )}
              {bookings?.items.length === 0 && (
                <p>
                  Henüz randevun yok.{" "}
                  <a href="#yeni-randevu">İlk randevunu planla</a>
                </p>
              )}
              {bookings?.items.map((b) => (
                <article key={b.id}>
                  <h3>
                    {b.serviceName} · {b.businessName}
                  </h3>
                  {b.requestsExpertConsultation && (
                    <p>
                      İşlem öncesi uzman değerlendirmesi talebi. Uzman onayı
                      değildir.
                    </p>
                  )}
                  {b.requestedProducts?.map((p) => (
                    <p key={p.productId}>
                      Ürün talebi · {p.name}
                      {p.variantLabel ? " · " + p.variantLabel : ""} ×{" "}
                      {p.quantity} · Teslimde ayrıca ödenir
                    </p>
                  ))}
                  <p>
                    {new Date(b.startsAt).toLocaleString("tr-TR", {
                      timeZone: b.timezone,
                    })}{" "}
                    · {b.locationName ?? "Konum bilgisi yok"} · {b.price}{" "}
                    {b.currency}
                  </p>
                  <p>
                    {labels[b.status]} · {b.timezone}
                  </p>
                  {["PENDING", "CONFIRMED"].includes(b.status) &&
                    Date.parse(b.startsAt) > Date.now() &&
                    btn("Randevuyu iptal et", async () => {
                      if (
                        !window.confirm(
                          b.serviceName +
                            " randevusu iptal edilsin mi? İşletmenin iptal kuralları geçerlidir.",
                        )
                      )
                        return;
                      setBookings(null);
                      clearDetail();
                      await c.cancelOwnBooking(api, actor, b);
                      await loadBookings();
                      setNotice("İptal kaydı doğrulandı.");
                    })}
                  {appointmentMessagingEnabled &&
                    b.status === "PENDING" &&
                    b.requestsExpertConsultation && (
                      <p>Uzman görüşmesi randevu onaylandıktan sonra açılır.</p>
                    )}
                  {appointmentMessagingEnabled && b.status !== "PENDING" && (
                    <AppointmentConversation
                      key={JSON.stringify([actor, b.businessId, b.id])}
                      api={api}
                      actorId={actor}
                      businessId={b.businessId}
                      appointmentId={b.id}
                      canSend={appointmentMessaging.canSendForAppointment(
                        b.status,
                      )}
                      expertConsultation={b.requestsExpertConsultation === true}
                      busy={busy}
                      run={run}
                    />
                  )}
                  <ExpertReviewPanel
                    key={JSON.stringify([
                      actor,
                      b.businessId,
                      b.id,
                      privacyRevision,
                    ])}
                    api={api}
                    privacyOperation={privacyOperation}
                    mode="owner"
                    businessId={b.businessId}
                    appointmentId={b.id}
                    allowShare={
                      appointmentMessagingEnabled &&
                      appointmentMessaging.canSendForAppointment(b.status)
                    }
                    busy={busy}
                    run={run}
                  />
                  {btn("Kampanya ölçüm iznini kaldır", async () => {
                    if (
                      !window.confirm(
                        "Bu randevuya ait isteğe bağlı kampanya ölçüm bağlantısı varsa kaldırılsın mı? Randevu değişmez.",
                      )
                    )
                      return;
                    await campaignLinks.withdrawCampaignMeasurement(
                      api,
                      b.businessId,
                      b.id,
                      actor,
                    );
                    setNotice(
                      "Kampanya ölçüm bağlantısı kaldırıldı veya mevcut değildi.",
                    );
                  })}
                  {b.status === "COMPLETED" && (
                    <VisitRating
                      key={actor + b.id}
                      busy={busy}
                      booking={b}
                      submit={(score) =>
                        void run(async () => {
                          const staffScore = await c.rateStaff(api, b, score);
                          setBookings((prev) =>
                            prev
                              ? {
                                  ...prev,
                                  items: prev.items.map((item) =>
                                    item.id === b.id &&
                                    item.businessId === b.businessId
                                      ? { ...item, staffScore }
                                      : item,
                                  ),
                                }
                              : prev,
                          );
                        })
                      }
                    />
                  )}
                  {b.status === "COMPLETED" &&
                    rebook(historicalBookingTarget(b.businessId, b))}
                  {b.status === "COMPLETED" &&
                    btn("Hizmet sonucunu incele", async () => {
                      clearDetail();
                      const next = await c.readOwnResult(api, actor, b);
                      setSelection(b);
                      setResult(next);
                    })}
                </article>
              ))}
              {bookings?.nextCursor &&
                btn("Daha eski randevular", () => loadBookings(true))}
              {selection && (
                <article>
                  <h3>{selection.serviceName} · Hizmet sonucu</h3>
                  {!result ? (
                    <p>Henüz sonuç kaydedilmedi.</p>
                  ) : (
                    <>
                      <p>{result.summary}</p>
                      {result.satisfaction ? (
                        <p>
                          Memnuniyet kaydedildi:{" "}
                          {outcomes[result.satisfaction.outcome as Outcome]}
                        </p>
                      ) : (
                        <>
                          <label>
                            Memnuniyet
                            <select
                              value={outcome}
                              disabled={busy}
                              onChange={(e) =>
                                setOutcome(e.target.value as Outcome | "")
                              }
                            >
                              <option value="">Seçin</option>
                              {Object.entries(outcomes).map(([k, v]) => (
                                <option key={k} value={k}>
                                  {v}
                                </option>
                              ))}
                            </select>
                          </label>
                          <button
                            type="button"
                            disabled={busy || !outcome}
                            onClick={() =>
                              void run(async () => {
                                if (
                                  !outcome ||
                                  !window.confirm(
                                    "Bu değerlendirme kaydedildikten sonra değiştirilemez. Onaylıyor musunuz?",
                                  )
                                )
                                  return;
                                const b = selection,
                                  answer = outcome;
                                clearDetail();
                                const verified = await c.recordOwnSatisfaction(
                                  api,
                                  actor,
                                  b,
                                  answer,
                                  crypto.randomUUID(),
                                );
                                setSelection(b);
                                setResult(verified);
                                setPassport(null);
                                setNotice("Memnuniyet kaydı doğrulandı.");
                              })
                            }
                          >
                            Değerlendirmeyi kaydet
                          </button>
                        </>
                      )}
                    </>
                  )}
                </article>
              )}
            </section>
            <section
              id="beauty-passport"
              tabIndex={-1}
              aria-labelledby="customer-passport-heading"
            >
              <header className="passport-banner">
                <h2 id="customer-passport-heading">Güzellik Pasaportun</h2>
                <p>
                  {passport?.items.length
                    ? passport.items.length +
                      (passport.nextCursor ? "+" : "") +
                      " bakım kaydı"
                    : "Hizmetlerin ve bakım sonuçların bir arada."}
                </p>
              </header>
              {btn(
                passport
                  ? "Hizmet geçmişimi yenile"
                  : "Hizmet geçmişimi göster",
                () => loadPassport(),
              )}
              {passport?.items.length === 0 && (
                <p>
                  Tamamlanan hizmetlerinin sonuçları burada görünecek.{" "}
                  <a
                    href="#randevularim"
                    onClick={() => {
                      if (!bookings) void run(() => loadBookings());
                    }}
                  >
                    Randevularıma git
                  </a>
                </p>
              )}
              <PassportTimeline
                key={actor + ":passport:" + privacyRevision}
                api={api}
                items={passport?.items ?? []}
                more={!!passport?.nextCursor}
                rebook={rebook}
                outcomes={outcomes}
                assistant={(businessId) =>
                  btn("Bakım asistanını aç", () =>
                    openPassportAssistant(businessId),
                  )
                }
              />
              <VisualPermissionCenter
                key={actor + ":permissions:" + privacyRevision}
                api={api}
                busy={busy}
                run={run}
                privacyOperation={privacyOperation}
              />
              <VisualReportHistory
                key={actor + ":visual-history:" + privacyRevision}
                onCareSuggestion={openCareSuggestion}
                privacyOperation={privacyOperation}
                api={api}
                bookingSetting={bookingSetting}
                onOffer={openBookingOffer}
                busy={busy}
                run={run}
              />
              <PrivateCarePanel
                key={actor + ":care:" + privacyRevision}
                api={api}
                busy={busy}
                run={run}
                suggestion={careSuggestion}
                onDismissSuggestion={() => setCareSuggestion(undefined)}
              />
              <PassportVisualComparison
                key={actor + ":visual-progress:" + privacyRevision}
                api={api}
                busy={busy}
                run={run}
              />
              <ExpertReviewPanel
                key={actor + ":expert-passport:" + privacyRevision}
                privacyOperation={privacyOperation}
                api={api}
                mode="passport"
                busy={busy}
                run={run}
              />
              {passport?.nextCursor &&
                btn("Daha eski sonuçlar", () => loadPassport(true))}
            </section>
            <LaunchInterestPanel
              key={actor + ":launch"}
              api={api}
              actorId={actor}
              busy={busy}
              run={run}
              showReferrals
              referralOrigin={referralOrigin}
            />
            <CustomerNotifications
              key={actor + ":notifications"}
              api={api}
              busy={busy}
              run={run}
            />
            <CustomerDemands
              key={actor + ":demand:" + (demandSeed?.revision ?? 0)}
              initialService={demandSeed?.service}
              initialCity={demandSeed?.city}
              api={api}
              busy={busy}
              run={run}
              bookingSetting={bookingSetting}
              onBook={openBookingOffer}
            />
          </div>
        </div>
      )}
    </div>
  );
}
