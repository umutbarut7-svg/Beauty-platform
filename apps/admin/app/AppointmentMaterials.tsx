"use client";
import { useEffect, useRef, useState } from "react";
import { MaterialCorrectionPanel } from "./MaterialCorrectionPanel";
import { ProductBarcodeCapture } from "./ProductBarcodeCapture";
import { materialScope } from "./ticket-desk-contract";
import {
  ApiError,
  type readMaterialProducts,
  materialProductLabel,
  retailBarcode,
  appendMaterialSuggestions,
  materialBalancePreview,
  type MaterialDraftLine,
  type CustomerFormulaPage,
  type readMaterialContext,
  materialTotal,
  type previewAppointmentMaterials,
  materialPreviewMatchesProduct,
  sameMaterialIdentity,
  formatMinorUnits,
  type AppointmentConsumption,
  type AppointmentConsumptionInput,
  type MvpApiClient,
  type InventoryUnit,
} from "@beauty-platform/types";

type Props = {
  api: MvpApiClient;
  businessId: string;
  appointmentId: string;
  onRestock?: (query: string, unit: InventoryUnit) => void;
  operator?: boolean;
  onDraftChange?: (blocked: boolean) => void;
  canCorrect?: boolean;
  busy: boolean;
  run: (action: () => Promise<void>) => Promise<void>;
};
const unit = { UNIT: "adet", ML: "ml", G: "g" } as const;

export function AppointmentMaterials({
  api,
  businessId,
  appointmentId,
  onRestock,
  operator = false,
  onDraftChange,
  canCorrect = false,
  busy,
  run,
}: Props) {
  const access = materialScope(api, businessId, appointmentId, operator);
  const [opened, setOpened] = useState(false);
  const [notice, setNotice] = useState("");
  const [services, setServices] = useState<
    Awaited<ReturnType<typeof readMaterialContext>>["services"]
  >([]);
  const [choice, setChoice] = useState("");
  const active = services.find((x) => x.serviceId === choice) ?? services[0];
  const label = (id?: string) =>
    services.find((x) => x.serviceId === id)?.serviceName;
  const [receipt, setReceipt] = useState<AppointmentConsumption | null>(null);
  const [products, setProducts] = useState<Awaited<
    ReturnType<typeof readMaterialProducts>
  > | null>(null);
  const [amounts, setAmounts] = useState<Record<string, string>>({});
  const [staleProducts, setStaleProducts] = useState<string[]>([]);
  const [formulas, setFormulas] = useState<CustomerFormulaPage>();
  const [reason, setReason] = useState("");
  const [review, setReview] = useState<AppointmentConsumptionInput | null>(
    null,
  );
  const [preview, setPreview] =
    useState<Awaited<ReturnType<typeof previewAppointmentMaterials>>>();
  const previewCost =
    preview?.costPreview?.status === "AVAILABLE"
      ? preview.costPreview
      : undefined;
  const [pending, setPending] = useState<AppointmentConsumptionInput | null>(
    null,
  );

  const draftBlocked =
    !receipt &&
    (pending !== null ||
      review !== null ||
      Object.values(amounts).some((value) => value.trim()));
  useEffect(() => {
    onDraftChange?.(draftBlocked);
    return () => onDraftChange?.(false);
  }, [draftBlocked, onDraftChange]);
  const [query, setQuery] = useState("");
  const [barcodeNotice, setBarcodeNotice] = useState("");
  const [focusProduct, setFocusProduct] = useState<string>();
  const appliedQuery = useRef("");
  const lookupEpoch = useRef(0);
  useEffect(
    () => () => {
      lookupEpoch.current++;
    },
    [api, businessId, appointmentId, operator],
  );
  useEffect(() => {
    if (!busy && focusProduct) {
      document
        .getElementById("material-" + appointmentId + "-" + focusProduct)
        ?.focus();
      setFocusProduct(undefined);
    }
  }, [busy, focusProduct, appointmentId]);
  async function loadProducts(more = false, scanned?: string) {
    const prior = more ? products : null;
    if (more && !prior?.nextCursor) return;
    const search = more ? appliedQuery.current : (scanned ?? query).trim();
    const barcode = !more ? retailBarcode(search) : undefined;
    const epoch = ++lookupEpoch.current;
    const page = barcode
      ? await access.barcode(barcode)
      : await access.products(prior?.nextCursor ?? undefined, search);
    if (epoch !== lookupEpoch.current) return;
    appliedQuery.current = search;
    setBarcodeNotice(
      barcode && !page.items.length
        ? "Bu işletmede bu barkoda sahip aktif sarf ürünü yok."
        : barcode && Number(page.items[0]?.stockQuantity) === 0
          ? "Barkod bulundu ancak ürünün mevcut stoğu sıfır."
          : "",
    );
    const retained = more
      ? (prior?.items ?? [])
      : (products?.items ?? []).filter((item) =>
          Object.entries(amounts).some(
            ([key, value]) => key.endsWith(":" + item.id) && value.trim(),
          ),
        );
    const merged = new Map(retained.map((item) => [item.id, item]));
    const stale = new Set(staleProducts.filter((id) => merged.has(id)));
    for (const item of page.items) {
      const existing = merged.get(item.id);
      if (
        existing &&
        Object.entries(amounts).some(
          ([key, value]) => key.endsWith(":" + item.id) && value.trim(),
        ) &&
        !sameMaterialIdentity(existing, item)
      ) {
        stale.add(item.id);
      } else {
        merged.set(item.id, item);
        stale.delete(item.id);
      }
    }
    setStaleProducts([...stale]);
    if (stale.size)
      setNotice(
        "Ürün varyantı değişti. Stokları yenileyip miktarları yeniden girin.",
      );
    const matched = barcode ? page.items[0] : undefined;
    if (matched && Number(matched.stockQuantity) > 0 && !stale.has(matched.id))
      setFocusProduct(matched.id);
    setProducts({
      ...page,
      items: matched
        ? [
            merged.get(matched.id)!,
            ...[...merged.values()].filter((item) => item.id !== matched.id),
          ]
        : [...merged.values()],
    });
  }
  async function load() {
    const { consumption: stored, services: options } = await access.context();
    setServices(options);
    setReceipt(stored);
    setOpened(true);
    if (stored) {
      setPending(null);
      setReview(null);
      setAmounts({});
    } else if (!pending && !products) {
      await loadProducts();
    }
  }
  const slots = services.length ? services.map((x) => x.serviceId) : [""];
  const keyFor = (id: string, serviceId = active?.serviceId ?? "") =>
    serviceId + ":" + id;
  const total = (id: string) =>
    materialTotal(slots.map((slot) => amounts[keyFor(id, slot)] ?? ""));
  const draftLines = (): MaterialDraftLine[] =>
    (products?.items ?? []).flatMap((product) =>
      slots.flatMap((serviceId) => {
        const quantity = amounts[keyFor(product.id, serviceId)];
        return quantity?.trim()
          ? [{ product, quantity, ...(serviceId ? { serviceId } : {}) }]
          : [];
      }),
    );
  const hasServiceDraft = (serviceId: string) =>
    Object.entries(amounts).some(
      ([key, value]) => key.startsWith(serviceId + ":") && value.trim(),
    );
  async function copySuggestions(serviceId: string) {
    if (
      !products ||
      !services.some((row) => row.serviceId === serviceId) ||
      hasServiceDraft(serviceId) ||
      receipt ||
      review ||
      pending
    )
      return;
    const suggestions = await access.suggestions(serviceId);
    if (!suggestions.length) {
      setNotice("Bu hizmet için henüz ortalama sarf reçetesi tanımlanmamış.");
      return;
    }
    appendSuggestions(serviceId, suggestions, "Ortalama sarf önerisi");
  }
  async function loadFormulas(more = false) {
    if (more && !formulas?.nextCursor) return;
    const page = await access.formulas(
      more ? (formulas?.nextCursor ?? undefined) : undefined,
    );
    setFormulas((old) =>
      more && old
        ? {
            ...page,
            items: [
              ...old.items,
              ...page.items.filter(
                (item) =>
                  !old.items.some(
                    (row) => row.appointmentId === item.appointmentId,
                  ),
              ),
            ],
          }
        : page,
    );
  }
  async function copyFormula(sourceId: string, serviceId: string) {
    if (
      !products ||
      !services.some((row) => row.serviceId === serviceId) ||
      hasServiceDraft(serviceId) ||
      receipt ||
      review ||
      pending
    )
      return;
    appendSuggestions(
      serviceId,
      await access.formulaDraft(sourceId, serviceId),
      "Geçmiş boya formülü",
    );
  }
  function appendSuggestions(
    serviceId: string,
    suggestions: MaterialDraftLine[],
    title: string,
  ) {
    if (!products) return;
    const current = draftLines();
    if (
      current.length !==
      Object.values(amounts).filter((value) => value.trim()).length
    ) {
      setNotice("Güncel ürünleri ve taslak satırlarını kontrol edin.");
      return;
    }
    const combined = appendMaterialSuggestions(
      current,
      suggestions,
      businessId,
      serviceId,
    );
    if (!combined) {
      setNotice(
        "Öneri eklenmedi. Ürün varyantlarını, mevcut hizmetleri ve 50 satır sınırını kontrol edin.",
      );
      return;
    }
    const merged = new Map(
      products.items.map((product) => [product.id, product]),
    );
    for (const line of combined) merged.set(line.product.id, line.product);
    setProducts({ ...products, items: [...merged.values()] });
    setAmounts(
      Object.fromEntries(
        combined.map((line) => [
          keyFor(line.product.id, line.serviceId),
          line.quantity,
        ]),
      ),
    );
    setChoice(serviceId);
    setNotice(
      `${title} eklendi. Gerçek miktarları düzenleyin; stok yalnız onayda düşer.`,
    );
  }
  async function prepare() {
    const items: AppointmentConsumptionInput["items"] = [];
    for (const product of products?.items ?? []) {
      for (const serviceId of slots) {
        const quantity = amounts[keyFor(product.id, serviceId)]
          ?.trim()
          .replace(",", ".");
        if (!quantity) continue;
        if (
          !product.isActive ||
          staleProducts.includes(product.id) ||
          !/^(?:0|[1-9]\d{0,11})(?:\.\d{1,3})?$/.test(quantity) ||
          Number(quantity) <= 0 ||
          !total(product.id) ||
          Number(total(product.id)) > Number(product.stockQuantity) ||
          (product.unit === "UNIT" && !Number.isInteger(Number(quantity)))
        ) {
          setNotice(
            product.name +
              " için kullanılabilir stoğu aşmayan geçerli bir miktar girin.",
          );
          return;
        }
        items.push({
          productId: product.id,
          quantity,
          ...(serviceId ? { serviceId } : {}),
        });
      }
    }
    if (
      !reason.trim() ||
      items.length < 1 ||
      items.length > 50 ||
      items.length !==
        Object.values(amounts).filter((value) => value.trim()).length
    ) {
      setNotice("Sarf açıklaması ve 1–50 ürün gerekiyor.");
      return;
    }
    setNotice("");
    setPreview(undefined);
    const payload = { reason: reason.trim(), items };
    const response = await access.preview(payload);
    if (
      response.products.some((product) =>
        products?.items.some(
          (item) =>
            item.id === product.productId &&
            !materialPreviewMatchesProduct(product, item),
        ),
      )
    )
      throw new Error("Sarf ürün bilgisi değişti; stokları yenileyin.");
    setPreview(response);
    setReview({ ...payload, expectedProducts: response.expectedProducts });
  }
  const submitting = useRef(false);
  async function save(payload: AppointmentConsumptionInput) {
    if (submitting.current) return;
    submitting.current = true;
    setPending(payload);
    setNotice("");
    try {
      const stored = await access.record(payload);
      setReceipt(stored);
      setPending(null);
      setReview(null);
      setAmounts({});
    } catch (error) {
      if (error instanceof ApiError && error.status === 401) throw error;
      const rejected =
        error instanceof ApiError &&
        [400, 403, 404, 409].includes(error.status);
      // A lost response can hide a committed receipt. Read the same scoped
      // visit, never automatically replay a stock-affecting operation.
      try {
        const stored = await access.receipt();
        if (stored || rejected) {
          setReceipt(stored);
          setPending(null);
          setReview(null);
          if (stored) {
            setAmounts({});
            setNotice(
              "Randevunun kayıtlı sarfı bulundu. Listeyi kontrol edin.",
            );
          } else
            setNotice(
              "Sarf kaydedilmedi. Stokları ve miktarları yeniden kontrol edin.",
            );
          return;
        }
      } catch (lookupError) {
        if (lookupError instanceof ApiError && lookupError.status === 401)
          throw lookupError;
      }
      setNotice(
        "Sarf sonucu doğrulanamadı. Aynı liste korundu; yeniden yazmadan kaydı kontrol edin.",
      );
    } finally {
      submitting.current = false;
    }
  }

  return (
    <section aria-label="Randevuda kullanılan ürünler">
      <h5>Randevu sarfı</h5>
      {notice && <p role="status">{notice}</p>}
      {!receipt && (!opened || pending) && (
        <button type="button" disabled={busy} onClick={() => void run(load)}>
          {pending ? "Sarf kaydının durumunu kontrol et" : "Sarf kaydını aç"}
        </button>
      )}
      {receipt ? (
        <div role="status">
          <p>
            {receipt.correctionRevision
              ? "Sarf düzeltildi · Revizyon " + receipt.correctionRevision
              : receipt.noMaterials
                ? "Bu hizmette ürün kullanılmadığı kaydedildi."
                : "Sarf kaydedildi. Stok düşümü tamamlandı."}
          </p>
          <ul>
            {receipt.items.map((line) => {
              const used = products?.items.find(
                (product) => product.id === line.productId,
              );
              const low =
                used?.isActive &&
                used.lowStockThreshold !== undefined &&
                Number(line.quantityAfter) <= Number(used.lowStockThreshold);
              return (
                <li key={(line.serviceId ?? "") + ":" + line.productId}>
                  {line.serviceName ??
                    (line.serviceId ? label(line.serviceId) : "")}
                  {line.serviceId ? " · " : ""}
                  {line.productName} · {line.brand ? line.brand + " · " : ""}
                  {line.colorCode ? line.colorCode + " · " : ""}
                  {line.sku} · {line.quantity} {unit[line.unit]} · Sarf sonrası
                  stok {line.quantityAfter}
                  {!operator && low && onRestock && (
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => onRestock(line.productName, line.unit)}
                    >
                      {line.productName} için tedarikçi bul
                    </button>
                  )}
                </li>
              );
            })}
          </ul>
          <p>{receipt.reason}</p>
          {!operator &&
            canCorrect &&
            (!receipt.noMaterials ||
              receipt.correctionRevision !== undefined) && (
              <MaterialCorrectionPanel
                key={appointmentId}
                api={api}
                businessId={businessId}
                appointmentId={appointmentId}
                busy={busy}
                run={run}
                onUpdated={async () => {
                  const stored = await access.receipt();
                  if (!stored)
                    throw new Error("Güncel sarf fişi doğrulanamadı.");
                  setReceipt(stored);
                }}
              />
            )}
        </div>
      ) : pending ? (
        <>
          <p role="status">
            Sonucu kontrol edin. Tekrar gönderirseniz aynı liste kullanılır.
          </p>
          <button
            type="button"
            disabled={busy}
            onClick={() => void run(() => save(pending))}
          >
            Aynı sarf listesini yeniden gönder
          </button>
        </>
      ) : review ? (
        <>
          <p>{review.reason}</p>
          <ul>
            {review.items.map((line) => (
              <li key={(line.serviceId ?? "") + ":" + line.productId}>
                {line.serviceId ? label(line.serviceId) + " · " : ""}
                {materialProductLabel(
                  products?.items.find((item) => item.id === line.productId),
                )}{" "}
                · {line.quantity}
              </li>
            ))}
          </ul>
          {!review.noMaterials && preview && (
            <section
              aria-label={
                operator ? "Onay sonrası stok" : "Onay sonrası stok ve maliyet"
              }
            >
              <h4>Onay sonrası stok</h4>
              {preview.products.map((product) => {
                const cost = previewCost?.products.find(
                  (item) => item.productId === product.productId,
                );
                return (
                  <p key={product.productId}>
                    {materialProductLabel(
                      products?.items.find(
                        (item) => item.id === product.productId,
                      ),
                    )}
                    {" · "}
                    {product.stockBefore} → {product.stockAfter}{" "}
                    {unit[product.unit]}
                    {cost && previewCost
                      ? " · Maliyet " +
                        formatMinorUnits(
                          cost.costMinor,
                          previewCost.currency,
                          previewCost.minorUnit,
                        )
                      : ""}
                  </p>
                );
              })}
              {previewCost && (
                <strong>
                  Toplam sarf maliyeti{" "}
                  {formatMinorUnits(
                    previewCost.totalMinor,
                    previewCost.currency,
                    previewCost.minorUnit,
                  )}
                </strong>
              )}
              {preview.costPreview?.status === "UNAVAILABLE" && (
                <p>
                  Maliyet kaydı eksik veya para birimi uyumsuz. Toplam
                  gösterilmiyor.
                </p>
              )}
            </section>
          )}
          <button
            type="button"
            disabled={busy}
            onClick={() => void run(() => save(review))}
          >
            {review.noMaterials
              ? "Ürün kullanılmadığını onayla"
              : "Sarfı onayla ve stoktan düş"}
          </button>
          <button type="button" disabled={busy} onClick={() => setReview(null)}>
            Listeyi düzenle
          </button>
        </>
      ) : (
        opened && (
          <>
            <button
              type="button"
              disabled={
                busy || Object.values(amounts).some((value) => value.trim())
              }
              onClick={() =>
                setReview({
                  noMaterials: true,
                  reason: "Bu hizmette ürün kullanılmadı.",
                  items: [],
                })
              }
            >
              Ürün kullanılmadı
            </button>
            {!products && (
              <button
                type="button"
                disabled={busy}
                onClick={() => void run(() => loadProducts())}
              >
                Ürünleri yükle
              </button>
            )}
            {products && (
              <form
                onSubmit={(event) => {
                  event.preventDefault();
                  void run(prepare);
                }}
              >
                {services.length > 1 && (
                  <fieldset>
                    <legend>Sarf hangi hizmete ait?</legend>
                    {services.map((x) => (
                      <button
                        type="button"
                        key={x.serviceId}
                        aria-pressed={active?.serviceId === x.serviceId}
                        disabled={busy}
                        onClick={() => setChoice(x.serviceId)}
                      >
                        {active?.serviceId === x.serviceId ? "✓ " : ""}
                        {x.serviceName}
                      </button>
                    ))}
                    <p>
                      Her hizmetin miktarını ayrı girin. Kalan stok tüm
                      hizmetleri içerir.
                    </p>
                  </fieldset>
                )}
                {active && !hasServiceDraft(active.serviceId) && (
                  <fieldset>
                    <legend>{active.serviceName} önerileri</legend>
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() =>
                        void run(() => copySuggestions(active.serviceId))
                      }
                    >
                      Ortalama sarfları taslağa al
                    </button>
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => void run(() => loadFormulas())}
                    >
                      Geçmiş boya formüllerini göster
                    </button>
                    {formulas && (
                      <>
                        {!formulas.items.some((visit) =>
                          visit.services.some(
                            (group) => group.serviceId === active.serviceId,
                          ),
                        ) && (
                          <p>
                            Bu sayfada hizmete ait onaylı formül bulunamadı.
                          </p>
                        )}
                        {formulas.items.flatMap((visit) =>
                          visit.services
                            .filter(
                              (group) => group.serviceId === active.serviceId,
                            )
                            .map((group) => (
                              <div
                                key={
                                  visit.appointmentId + ":" + group.serviceId
                                }
                              >
                                <p>
                                  {new Date(visit.startsAt).toLocaleDateString(
                                    "tr-TR",
                                  )}
                                  {visit.staffName
                                    ? " · " + visit.staffName
                                    : ""}{" "}
                                  · {group.serviceName}
                                </p>
                                <ul>
                                  {group.items.map((line) => (
                                    <li key={line.productId}>
                                      {[
                                        line.productName,
                                        line.brand,
                                        line.colorCode,
                                        line.sku,
                                      ]
                                        .filter(Boolean)
                                        .join(" · ")}{" "}
                                      · {line.quantity} {unit[line.unit]}
                                    </li>
                                  ))}
                                </ul>
                                <button
                                  type="button"
                                  disabled={busy}
                                  onClick={() =>
                                    void run(() =>
                                      copyFormula(
                                        visit.appointmentId,
                                        group.serviceId,
                                      ),
                                    )
                                  }
                                >
                                  Bu formülü taslağa al
                                </button>
                              </div>
                            )),
                        )}
                        {!!formulas.nextCursor && (
                          <button
                            type="button"
                            disabled={busy}
                            onClick={() => void run(() => loadFormulas(true))}
                          >
                            Daha eski formüller
                          </button>
                        )}
                      </>
                    )}
                  </fieldset>
                )}
                <label>
                  Ürün, barkod, SKU, model veya renk kodu ara
                  <input
                    value={query}
                    maxLength={80}
                    disabled={busy}
                    onChange={(event) => setQuery(event.target.value)}
                    onKeyDown={(event) => {
                      if (event.key === "Enter") {
                        event.preventDefault();
                        if (!busy) void run(() => loadProducts());
                      }
                    }}
                  />
                </label>
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => void run(() => loadProducts())}
                >
                  Sarf ürünlerini ara
                </button>
                <ProductBarcodeCapture
                  busy={busy}
                  run={run}
                  onCode={async (code) => {
                    setQuery(code);
                    await loadProducts(false, code);
                  }}
                />
                {barcodeNotice && <p role="status">{barcodeNotice}</p>}
                {products.items
                  .filter(
                    (product) =>
                      product.isActive &&
                      (Number(product.stockQuantity) > 0 ||
                        slots.some((slot) =>
                          amounts[keyFor(product.id, slot)]?.trim(),
                        )),
                  )
                  .map((product) => (
                    <p key={product.id}>
                      {staleProducts.includes(product.id) && (
                        <span role="alert">
                          Ürün varyantı değişti. Stokları yenileyip miktarı
                          yeniden girin.
                        </span>
                      )}
                      <label>
                        {materialProductLabel(product)} · Stok{" "}
                        {product.stockQuantity} {unit[product.unit]}
                        <input
                          id={"material-" + appointmentId + "-" + product.id}
                          aria-label={`${materialProductLabel(product)} sarf miktarı`}
                          inputMode={
                            product.unit === "UNIT" ? "numeric" : "decimal"
                          }
                          maxLength={16}
                          value={amounts[keyFor(product.id)] ?? ""}
                          disabled={busy}
                          onChange={(event) =>
                            setAmounts({
                              ...amounts,
                              [keyFor(product.id)]: event.target.value,
                            })
                          }
                        />
                      </label>
                      <output>
                        {materialBalancePreview(
                          product,
                          total(product.id),
                          unit[product.unit],
                        )}
                      </output>
                    </p>
                  ))}
                {notice && (
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() =>
                      void run(async () => {
                        await loadProducts();
                        setAmounts({});
                        setStaleProducts([]);
                        setNotice("");
                      })
                    }
                  >
                    Stokları yenile ve miktarları temizle
                  </button>
                )}
                {products.nextCursor && (
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => void run(() => loadProducts(true))}
                  >
                    Diğer ürünleri yükle
                  </button>
                )}
                <label>
                  Sarf açıklaması{" "}
                  <input
                    required
                    maxLength={200}
                    value={reason}
                    disabled={busy}
                    onChange={(event) => setReason(event.target.value)}
                  />
                </label>
                <button disabled={busy}>Sarf listesini kontrol et</button>
              </form>
            )}
          </>
        )
      )}
    </section>
  );
}
