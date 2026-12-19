"use client";
import { ProductOrders } from "../../ProductOrders";
import { useEffect, useRef, useState } from "react";
import {
  bookingBasket,
  productOrders,
  type MvpCatalog,
  type PublicProduct,
  ApiError,
  MvpApiClient,
  campaignLinks,
  type OrzellShareTarget,
  type PublishedShareService,
} from "@beauty-platform/types";
import {
  initialSharedBookingSelection,
  parseSharedQuote,
  parseSharedReceipt,
  sameSharedPrice,
  type SharedBookingReceipt,
} from "./booking-contract";

export function SharedBooking({
  apiBase,
  target,
  published,
  campaignReference = null,
  existingSession,
}: {
  apiBase: string;
  target: OrzellShareTarget;
  published: PublishedShareService;
  campaignReference?: string | null;
  existingSession?: {
    api: MvpApiClient;
    onExpired: () => void;
    onBookingsChanged: () => Promise<void>;
    onSaveDemand?: (selection: { service: string; city: string }) => void;
  };
}) {
  const [api] = useState(
    () => existingSession?.api ?? new MvpApiClient(apiBase),
  );
  const [signedIn, setSignedIn] = useState(!!existingSession);
  const [catalog, setCatalog] = useState<MvpCatalog | null>(null);
  const [counts, setCounts] = useState<Map<string, string>>(new Map());
  const [extras, setExtras] = useState<string[]>([]);
  const [goods, setGoods] = useState<PublicProduct[]>([]);
  const [cursor, setCursor] = useState<string | null>(null);
  const [products, setProducts] = useState<bookingBasket.RequestedProduct[]>(
    [],
  );
  const [measure, setMeasure] = useState(false);
  const [consultation, setConsultation] = useState(false);
  const [mode, setMode] = useState<"login" | "register">("login");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [busy, setBusy] = useState(false);
  const running = useRef(false);
  const [message, setMessage] = useState("");
  const [initialSelection] = useState(() =>
    initialSharedBookingSelection(target, published),
  );
  const [locationId, setLocationId] = useState(initialSelection.locationId);
  const [professionalId, setProfessionalId] = useState(
    initialSelection.professionalId,
  );
  const [date, setDate] = useState(initialSelection.date);
  const [timezone, setTimezone] = useState(published.business.timezone);
  const [quote, setQuote] = useState<ReturnType<typeof parseSharedQuote>>(null);
  const [startsAt, setStartsAt] = useState("");
  const [receipts, setReceipts] = useState<SharedBookingReceipt[]>([]);
  function clearQuote() {
    setConsultation(false);
    setMeasure(false);
    setQuote(null);
    setStartsAt("");
  }
  async function run(action: () => Promise<void>) {
    if (running.current) return;
    running.current = true;
    setBusy(true);
    setMessage("");
    try {
      await action();
    } catch (error) {
      if (error instanceof ApiError && error.status === 401) {
        api.clear();
        existingSession?.onExpired();
        clearBasket();
        setSignedIn(false);
        setReceipts([]);
        clearQuote();
      }
      setMessage(
        error instanceof ApiError && error.status < 500
          ? error.message
          : "İşlem sonucu doğrulanamadı. Yeniden talep göndermeden önce randevularınızı kontrol edin.",
      );
    } finally {
      running.current = false;
      setBusy(false);
    }
  }
  function clearBasket() {
    setCatalog(null);
    setGoods([]);
    setCursor(null);
    setProducts([]);
    setExtras([]);
    setCounts(new Map());
    clearQuote();
  }
  async function readGoods(after?: string) {
    const page = await productOrders.readCatalog(
      api,
      target.businessId,
      "",
      after,
    );
    if (after && page.nextCursor === after) throw new Error("Invalid cursor");
    setGoods((old) =>
      after
        ? [...old, ...page.items.filter((p) => !old.some((x) => p.id === x.id))]
        : page.items,
    );
    setCursor(page.nextCursor);
  }
  const fee = published.service.currency;
  const choices =
    catalog?.services.filter(
      (s) => s.id !== target.serviceId && s.currency === fee,
    ) ?? [];
  const selectedServices = [
    published.service,
    ...extras.map((id) => choices.find((s) => s.id === id)!),
  ];
  const units = selectedServices.map((s) =>
    bookingBasket.perUnit(s.measure) ? (counts.get(s.id) ?? "1") : "1",
  );
  const catalogLines = selectedServices.map((s, i) => ({
    currency: s.currency,
    price: bookingBasket.serviceAmount(s.price, units[i]!) ?? "",
  }));
  const validUnits = catalogLines.every((line) => !!line.price);
  const quantityFields: Record<string, string> = units.some((n) => n !== "1")
    ? { serviceQuantities: units.join(",") }
    : {};
  function unitControl(
    s: typeof published.service | MvpCatalog["services"][number],
  ) {
    if (!bookingBasket.perUnit(s.measure)) return null;
    const raw = counts.get(s.id) ?? "1";
    const amount = bookingBasket.serviceAmount(s.price, raw);
    const n = amount === null ? 0 : Number(raw);
    const change = (value: string) => {
      setCounts(new Map(counts).set(s.id, value));
      clearQuote();
    };
    return (
      <div
        key={s.id}
        className="visit-product"
        style={{
          justifyContent: "space-between",
          padding: "0.85rem",
          background: "var(--raised)",
        }}
      >
        <span style={{ flexBasis: "100%", overflowWrap: "anywhere" }}>
          {s.name}
          <small>
            {s.price} {fee} / adet · Süre sabit
          </small>
        </span>
        <div className="visit-quantity">
          <button
            type="button"
            disabled={busy || n <= 1}
            aria-label={s.name + " adedini azalt"}
            onClick={() => change(String(n - 1))}
          >
            −
          </button>
          <input
            disabled={busy}
            inputMode="numeric"
            maxLength={8}
            aria-invalid={amount === null}
            style={{ width: "4.2rem", minHeight: 44 }}
            aria-label={s.name + " adedi"}
            value={raw}
            onChange={(e) => change(e.target.value)}
          />
          <button
            type="button"
            disabled={busy || n >= 999}
            aria-label={s.name + " adedini artır"}
            onClick={() => change(String(n + 1))}
          >
            +
          </button>
        </div>
        <strong aria-live="polite">
          {amount !== null
            ? amount + " " + fee
            : /^[1-9]\d{0,2}$/.test(raw)
              ? "Tutar sınırı aşıldı. Adedi azaltın."
              : "1–999 adet girin"}
        </strong>
      </div>
    );
  }
  function supports(id: string, ids: string[]) {
    if (!ids.length) return true;
    return (
      catalog?.staff.some(
        (s) =>
          s.id === id &&
          (!locationId ||
            s.locations?.some((l) => l.locationId === locationId)) &&
          [target.serviceId, ...ids].every((service) =>
            s.services.some((x) => x.serviceId === service),
          ),
      ) ?? false
    );
  }
  async function loadQuote(selection: typeof initialSelection) {
    clearQuote();
    if (!validUnits) return;
    const params = new URLSearchParams({
      ...quantityFields,
      businessId: target.businessId,
      serviceId: target.serviceId,
      ...selection,
      ...(extras.length ? { extra: extras.join(",") } : {}),
    });
    const next = parseSharedQuote(
      await api.request<unknown>(
        `/discovery/shared-service/availability?${params}`,
      ),
      { ...target, ...selection },
    );
    if (!next || next.published.service.currency !== fee)
      throw new Error("Invalid availability quote");
    setQuote(next);
    setTimezone(next.published.business.timezone);
    if (!next.slots.length)
      setMessage(
        "Bu seçim için uygun saat bulunamadı. Başka bir gün veya uzman seçin.",
      );
  }
  const started = useRef(false);
  useEffect(() => {
    if (
      !existingSession ||
      started.current ||
      !initialSelection.locationId ||
      !initialSelection.professionalId
    )
      return;
    started.current = true;
    void run(() => loadQuote(initialSelection));
  }, [existingSession, initialSelection]);
  const time = (value: string) =>
    new Intl.DateTimeFormat("tr-TR", {
      dateStyle: "medium",
      timeStyle: "short",
      timeZone: timezone,
    }).format(new Date(value));
  const selectedStaff = quote?.published.professionals.find(
    (staff) => staff.id === professionalId,
  );
  const selectedSlot = quote?.slots.find((slot) => slot.startsAt === startsAt);
  const bookingAvailable =
    published.locations.length > 0 && published.professionals.length > 0;
  const shop = (
    <ProductOrders
      key={target.businessId}
      api={api}
      mode="shop"
      businessId={target.businessId}
      run={run}
      busy={busy}
    />
  );
  if (signedIn && !bookingAvailable)
    return (
      <section className="visit-booking">
        {!existingSession && (
          <button
            disabled={busy}
            type="button"
            onClick={() =>
              void run(async () => {
                try {
                  await api.logout();
                } finally {
                  clearBasket();
                  setSignedIn(false);
                  setReceipts([]);
                  clearQuote();
                }
              })
            }
          >
            Çıkış yap
          </button>
        )}
        <p>Bu hizmet için web randevusu şu anda kullanılamıyor.</p>
        {shop}
        {message && <p role="alert">{message}</p>}
      </section>
    );
  return (
    <section className="visit-booking" aria-label="Web randevusu">
      <h2>{bookingAvailable ? "Randevu ve ürünler" : "Ürün siparişi"}</h2>
      {!signedIn ? (
        <>
          <p>Ürün siparişi veya randevu talebi için giriş yapın.</p>
          <form
            onSubmit={(event) => {
              event.preventDefault();
              void run(async () => {
                clearQuote();
                setReceipts([]);
                try {
                  await api.signIn(mode, email, password);
                  setSignedIn(true);
                } finally {
                  setPassword("");
                }
              });
            }}
          >
            <label>
              E-posta
              <input
                type="email"
                autoComplete="username"
                required
                value={email}
                disabled={busy}
                onChange={(e) => setEmail(e.target.value)}
              />
            </label>
            <label>
              Parola
              <input
                type="password"
                autoComplete={
                  mode === "login" ? "current-password" : "new-password"
                }
                minLength={mode === "register" ? 12 : 1}
                required
                value={password}
                disabled={busy}
                onChange={(e) => setPassword(e.target.value)}
              />
            </label>
            <button disabled={busy} type="submit">
              {mode === "login" ? "Giriş yap" : "Hesap oluştur"}
            </button>
            <button
              disabled={busy}
              type="button"
              onClick={() => {
                setMode(mode === "login" ? "register" : "login");
                setPassword("");
              }}
            >
              {mode === "login"
                ? "Yeni hesap oluştur"
                : "Mevcut hesabımla giriş yap"}
            </button>
          </form>
        </>
      ) : (
        <>
          {!existingSession && (
            <button
              disabled={busy}
              onClick={() =>
                void run(async () => {
                  try {
                    await api.logout();
                  } finally {
                    clearBasket();
                    setSignedIn(false);
                    setReceipts([]);
                    clearQuote();
                  }
                })
              }
            >
              Çıkış yap
            </button>
          )}
          {unitControl(published.service)}
          {shop}
          {!catalog ? (
            <button
              type="button"
              disabled={busy}
              onClick={() =>
                void run(async () => {
                  const data = await api.request<MvpCatalog>(
                    "/mvp/v1/catalog/" + target.businessId,
                  );
                  if (
                    data.id !== target.businessId ||
                    !data.services.some(
                      (x) => x.id === target.serviceId && x.currency === fee,
                    )
                  )
                    throw new Error("Invalid catalog");
                  setCatalog(data);
                })
              }
            >
              Hizmet veya ürün ekle
            </button>
          ) : (
            <fieldset
              disabled={busy}
              style={{
                borderRadius: 18,
                border: "1px solid var(--border)",
                padding: 16,
              }}
            >
              <legend>Sepetim · {published.service.name}</legend>
              {choices.map((s) => (
                <label key={s.id} className="visit-option">
                  <input
                    type="checkbox"
                    checked={extras.includes(s.id)}
                    disabled={
                      !extras.includes(s.id) &&
                      (extras.length >= 3 ||
                        !published.professionals.some((p) =>
                          supports(p.id, [...extras, s.id]),
                        ))
                    }
                    onChange={(e) => {
                      const ids = e.target.checked
                        ? [...extras, s.id]
                        : extras.filter((id) => id !== s.id);
                      setExtras(ids);
                      clearQuote();
                      if (!supports(professionalId, ids))
                        setProfessionalId(
                          published.professionals.find((p) =>
                            supports(p.id, ids),
                          )?.id ?? "",
                        );
                    }}
                  />
                  <span>
                    {s.name}
                    <small>{s.durationMinutes} dk</small>
                  </span>
                  <strong>
                    {s.price} {fee}
                    {bookingBasket.perUnit(s.measure) ? " / adet" : ""}
                  </strong>
                </label>
              ))}
              {selectedServices.slice(1).map(unitControl)}
              {catalog.inventoryAvailable && !goods.length && (
                <button
                  type="button"
                  onClick={() => void run(() => readGoods())}
                >
                  Ürünleri göster
                </button>
              )}
              {goods
                .filter(
                  (p) =>
                    p.unit === "UNIT" &&
                    p.currency === fee &&
                    p.availability === "IN_STOCK",
                )
                .map((p) => {
                  const prior = products.find((l) => l.productId === p.id);
                  const q = prior?.quantity ?? 0;
                  const variantChanged =
                    prior?.expectedVariant !== undefined &&
                    prior.expectedVariant !== p.variantKey;
                  function changeQuantity(quantity: number) {
                    if (
                      !Number.isInteger(quantity) ||
                      quantity < 0 ||
                      quantity > 99 ||
                      (variantChanged && quantity > 0)
                    )
                      return;
                    const rest = products.filter((l) => l.productId !== p.id);
                    setProducts(
                      quantity
                        ? [
                            ...rest,
                            {
                              productId: p.id,
                              name: p.name,
                              ...productOrders.productVariantSelection(p),
                              price: p.price,
                              currency: fee,
                              quantity,
                            },
                          ]
                        : rest,
                    );
                    clearQuote();
                  }
                  return (
                    <div className="visit-product" key={p.id}>
                      <span>
                        {p.name}
                        {p.variantLabel && <small>{p.variantLabel}</small>}
                        <small>
                          {p.price} {fee} / adet
                        </small>
                      </span>
                      {variantChanged ? (
                        <button type="button" onClick={() => changeQuantity(0)}>
                          Varyant değişti · Seçimi kaldır
                        </button>
                      ) : (
                        <div className="visit-quantity">
                          <button
                            type="button"
                            disabled={!q}
                            aria-label={p.name + " azalt"}
                            onClick={() => changeQuantity(q - 1)}
                          >
                            −
                          </button>
                          <input
                            type="number"
                            inputMode="numeric"
                            aria-label={p.name + " adet"}
                            min={0}
                            max={99}
                            step={1}
                            value={q}
                            disabled={!q && products.length >= 20}
                            onChange={(e) =>
                              changeQuantity(Number(e.target.value))
                            }
                          />
                          <button
                            type="button"
                            disabled={q >= 99 || (!q && products.length >= 20)}
                            aria-label={p.name + " artır"}
                            onClick={() => changeQuantity(q + 1)}
                          >
                            +
                          </button>
                        </div>
                      )}
                    </div>
                  );
                })}
              {cursor && (
                <button
                  type="button"
                  onClick={() => void run(() => readGoods(cursor))}
                >
                  Diğer ürünler
                </button>
              )}
              {validUnits && (
                <p className="visit-estimate">
                  Katalog toplamı ·{" "}
                  {bookingBasket.total([...catalogLines, ...products], fee)}{" "}
                  {fee}. Uzman seçimiyle kesin hizmet bedeli ve süre
                  güncellenir.
                </p>
              )}
              <button
                className="visit-secondary"
                type="button"
                onClick={clearBasket}
              >
                Tek hizmete dön
              </button>
            </fieldset>
          )}
          <form
            className="visit-plan"
            onSubmit={(event) => {
              event.preventDefault();
              void run(() => loadQuote({ locationId, professionalId, date }));
            }}
          >
            <label>
              Konum
              <select
                aria-label="Konum"
                required
                disabled={busy}
                value={locationId}
                onChange={(e) => {
                  setLocationId(e.target.value);
                  if (extras.length && !target.professionalId)
                    setProfessionalId("");
                  clearQuote();
                }}
              >
                <option value="">Konum seçin</option>
                {published.locations.map((location) => (
                  <option key={location.id} value={location.id}>
                    {location.name}
                  </option>
                ))}
              </select>
            </label>
            <label>
              Uzman
              <select
                aria-label="Uzman"
                required
                disabled={busy || Boolean(target.professionalId)}
                value={professionalId}
                onChange={(e) => {
                  setProfessionalId(e.target.value);
                  clearQuote();
                }}
              >
                <option value="">Uzman seçin</option>
                {published.professionals.map((staff) => (
                  <option
                    key={staff.id}
                    value={staff.id}
                    disabled={!supports(staff.id, extras)}
                  >
                    {staff.displayName}
                  </option>
                ))}
              </select>
            </label>
            <label>
              Gün
              <input
                type="date"
                required
                disabled={busy}
                value={date}
                onChange={(e) => {
                  setDate(e.target.value);
                  clearQuote();
                }}
              />
            </label>
            <p>Saatler {timezone} saat dilimindedir.</p>
            <button
              type="submit"
              disabled={
                busy || !validUnits || !supports(professionalId, extras)
              }
            >
              Uygun saatleri göster
            </button>
          </form>
          {quote &&
            quote.slots.length === 0 &&
            (existingSession?.onSaveDemand ? (
              <button
                type="button"
                disabled={busy}
                onClick={() =>
                  existingSession.onSaveDemand?.({
                    service: quote.published.service.name.slice(0, 120),
                    city:
                      quote.published.locations
                        .find(({ id }) => id === locationId)
                        ?.city?.slice(0, 100) ?? "",
                  })
                }
              >
                Müsait saatler için hizmet talebi oluştur
              </button>
            ) : (
              <a href="/customer#hizmet-taleplerim">Hizmet taleplerimi aç</a>
            ))}
          {quote && quote.slots.length > 0 && (
            <>
              <div
                className="visit-times"
                role="group"
                aria-label="İlk uygun saatler"
              >
                {quote.slots.slice(0, 6).map((slot) => (
                  <button
                    type="button"
                    key={slot.startsAt}
                    disabled={busy}
                    aria-label={time(slot.startsAt)}
                    aria-pressed={startsAt === slot.startsAt}
                    onClick={() => {
                      if (startsAt !== slot.startsAt) setConsultation(false);
                      setStartsAt(slot.startsAt);
                    }}
                  >
                    {new Intl.DateTimeFormat("tr-TR", {
                      timeZone: timezone,
                      timeStyle: "short",
                    }).format(new Date(slot.startsAt))}
                  </button>
                ))}
              </div>
              {quote.slots.length > 6 && (
                <label>
                  Uygun saat
                  <select
                    aria-label="Uygun saat"
                    disabled={busy}
                    value={startsAt}
                    onChange={(e) => {
                      setConsultation(false);
                      setStartsAt(e.target.value);
                    }}
                  >
                    <option value="">Saat seçin</option>
                    {quote.slots.map((slot) => (
                      <option key={slot.startsAt} value={slot.startsAt}>
                        {time(slot.startsAt)}
                      </option>
                    ))}
                  </select>
                </label>
              )}
              {selectedSlot && selectedStaff && (
                <>
                  <div className="visit-summary" aria-live="polite">
                    <p>
                      <strong>
                        {selectedServices
                          .map(
                            (s, i) =>
                              s.name +
                              (bookingBasket.perUnit(s.measure)
                                ? " × " + units[i]
                                : ""),
                          )
                          .join(" + ")}
                      </strong>
                      <br />
                      {selectedStaff.displayName} ·{" "}
                      {time(selectedSlot.startsAt)} · {selectedStaff.price}{" "}
                      {quote.published.service.currency} ·{" "}
                      {selectedStaff.durationMinutes} dakika
                    </p>
                    {products.length > 0 && (
                      <p>
                        {products
                          .map((p) => p.name + " × " + p.quantity)
                          .join(", ")}{" "}
                        · Teslimde ayrıca {bookingBasket.total(products, fee)}{" "}
                        {fee}. Stok ayrılmaz.
                      </p>
                    )}
                    {products.length > 0 && (
                      <strong>
                        Ürünlerle birlikte tahmini toplam ·{" "}
                        {bookingBasket.total(
                          [
                            {
                              price: selectedStaff.price,
                              currency: quote.published.service.currency,
                            },
                            ...products,
                          ],
                          fee,
                        )}{" "}
                        {fee}
                      </strong>
                    )}
                    <small>Bu adımda ödeme alınmaz.</small>
                  </div>
                  <label>
                    <input
                      type="checkbox"
                      checked={consultation}
                      disabled={busy}
                      onChange={(e) => setConsultation(e.target.checked)}
                    />
                    İşlem öncesi uzman değerlendirmesi iste (isteğe bağlı).
                    Yalnız bu istek işletmeye iletilir; fotoğraf veya AI raporu
                    paylaşılmaz.
                  </label>
                  {campaignReference && (
                    <label>
                      <input
                        type="checkbox"
                        checked={measure}
                        disabled={busy}
                        onChange={(e) => setMeasure(e.target.checked)}
                      />
                      Bu randevunun kampanya bağlantısıyla ilişkilendirilerek
                      tamamlanma ve toplu tahsilat ölçümüne dahil edilmesine
                      izin veriyorum (isteğe bağlı). Hesabımdan kaldırabilirim.
                    </label>
                  )}
                  <button
                    disabled={busy}
                    onClick={() =>
                      void run(async () => {
                        const input = {
                          ...campaignLinks.campaignBookingFields(
                            campaignReference,
                            measure,
                          ),
                          ...quantityFields,
                          ...(consultation
                            ? { requestsExpertConsultation: true }
                            : {}),
                          idempotencyKey: globalThis.crypto.randomUUID(),
                          businessId: target.businessId,
                          serviceId: target.serviceId,
                          professionalId,
                          locationId,
                          startsAt: selectedSlot.startsAt,
                          ...(extras.length
                            ? { additionalServiceIds: extras }
                            : {}),
                          ...(products.length
                            ? {
                                requestedProducts: products.map(
                                  ({
                                    productId,
                                    quantity,
                                    price,
                                    expectedVariant,
                                  }) => ({
                                    productId,
                                    quantity,
                                    price,
                                    ...(expectedVariant !== undefined
                                      ? { expectedVariant }
                                      : {}),
                                  }),
                                ),
                              }
                            : {}),
                          expectedPrice: selectedStaff.price,
                          expectedCurrency: quote.published.service.currency,
                          expectedDurationMinutes:
                            selectedStaff.durationMinutes,
                        };
                        // Clear the draft before the only write attempt. A lost response never triggers retry.
                        clearQuote();
                        const receipt = parseSharedReceipt(
                          await api.request<unknown>(
                            "/discovery/shared-service/bookings",
                            "POST",
                            input,
                          ),
                          { ...target, professionalId },
                        );
                        if (
                          !receipt ||
                          receipt.status !== "PENDING" ||
                          receipt.startsAt !== input.startsAt ||
                          receipt.locationId !== input.locationId ||
                          !sameSharedPrice(
                            receipt.price,
                            input.expectedPrice,
                          ) ||
                          receipt.currency !== input.expectedCurrency ||
                          Date.parse(receipt.endsAt) -
                            Date.parse(receipt.startsAt) !==
                            input.expectedDurationMinutes * 60_000
                        )
                          throw new Error("Unverified receipt");
                        setReceipts([receipt]);
                        setMeasure(false);
                        setMessage(
                          (receipt.requestsExpertConsultation === true) !==
                            consultation
                            ? "Randevu kaydedildi; uzman değerlendirme isteği doğrulanamadı. Yeni randevu göndermeden kaydınızı kontrol edin."
                            : "Randevu talebiniz alındı. İşletme onayı bekleniyor.",
                        );
                        clearBasket();
                        await existingSession?.onBookingsChanged();
                      })
                    }
                  >
                    Randevu talebini gönder
                  </button>
                </>
              )}
            </>
          )}
          <button
            className="visit-secondary"
            disabled={busy}
            onClick={() =>
              void run(async () => {
                const params = new URLSearchParams({
                  businessId: target.businessId,
                  serviceId: target.serviceId,
                  ...(target.professionalId
                    ? { professionalId: target.professionalId }
                    : {}),
                });
                const response = await api.request<{ items: unknown[] }>(
                  `/discovery/shared-service/bookings?${params}`,
                );
                if (
                  !Array.isArray(response.items) ||
                  response.items.length > 50
                )
                  throw new Error("Invalid bookings");
                const rows = response.items.map((item) =>
                  parseSharedReceipt(item, target),
                );
                if (rows.some((row) => !row))
                  throw new Error("Invalid receipt");
                setReceipts(
                  rows.filter(
                    (row): row is SharedBookingReceipt => row !== null,
                  ),
                );
                if (!rows.length)
                  setMessage(
                    "Bu hizmet için hesabınıza ait randevu bulunamadı.",
                  );
              })
            }
          >
            Randevularımı kontrol et
          </button>
          {receipts.map((receipt) => (
            <article key={receipt.id} aria-label="Randevu kaydı">
              <p>
                {time(receipt.startsAt)} · {receipt.price} {receipt.currency}
              </p>
              <p>
                {receipt.status === "PENDING"
                  ? "İşletme onayı bekleniyor"
                  : receipt.status === "CONFIRMED"
                    ? "İşletme tarafından onaylandı"
                    : receipt.status === "CANCELLED"
                      ? "Randevu iptal edildi"
                      : "Randevu durumu güncellendi"}
              </p>
              {receipt.requestsExpertConsultation && (
                <p>İşlem öncesi uzman değerlendirmesi talebi.</p>
              )}
              <p>Kayıt: {receipt.id}</p>
              {["PENDING", "CONFIRMED"].includes(receipt.status) && (
                <button
                  disabled={busy}
                  onClick={() =>
                    void run(async () => {
                      const result = parseSharedReceipt(
                        await api.request<unknown>(
                          `/discovery/shared-service/bookings/${receipt.id}/cancel`,
                          "POST",
                          { businessId: receipt.businessId },
                        ),
                        target,
                      );
                      if (
                        !result ||
                        result.id !== receipt.id ||
                        result.status !== "CANCELLED"
                      )
                        throw new Error("Unverified cancellation");
                      setReceipts((rows) =>
                        rows.map((row) =>
                          row.id === result.id ? result : row,
                        ),
                      );
                      setMessage("Randevunuz iptal edildi.");
                      await existingSession?.onBookingsChanged();
                    })
                  }
                >
                  Bu randevuyu iptal et
                </button>
              )}
            </article>
          ))}
        </>
      )}
      {busy && <p role="status">İşleniyor…</p>}
      {message && <p role="alert">{message}</p>}
    </section>
  );
}
