"use client";
import { useState } from "react";
import {
  ApiError,
  businessInventory,
  readAppointmentMaterials,
  readMaterialContext,
  materialTotal,
  recordAppointmentMaterials,
  type AppointmentConsumption,
  type AppointmentConsumptionInput,
  type MvpApiClient,
  type InventoryUnit,
} from "@beauty-platform/types";

type Props = {
  api: MvpApiClient;
  businessId: string;
  appointmentId: string;
  onRestock: (query: string, unit: InventoryUnit) => void;
  busy: boolean;
  run: (action: () => Promise<void>) => Promise<void>;
};
const unit = { UNIT: "adet", ML: "ml", G: "g" } as const;

export function AppointmentMaterials({
  api,
  businessId,
  appointmentId,
  onRestock,
  busy,
  run,
}: Props) {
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
    ReturnType<typeof businessInventory.readProducts>
  > | null>(null);
  const [amounts, setAmounts] = useState<Record<string, string>>({});
  const [reason, setReason] = useState("");
  const [review, setReview] = useState<AppointmentConsumptionInput | null>(
    null,
  );
  const [pending, setPending] = useState<AppointmentConsumptionInput | null>(
    null,
  );

  async function loadProducts(more = false) {
    const prior = more ? products : null;
    if (more && !prior?.nextCursor) return;
    const page = await businessInventory.readProducts(
      api,
      businessId,
      prior?.nextCursor ?? undefined,
    );
    const seen = new Set(prior?.items.map((item) => item.id));
    setProducts({
      ...page,
      items: [
        ...(prior?.items ?? []),
        ...page.items.filter((item) => !seen.has(item.id)),
      ],
    });
  }
  async function load() {
    const { consumption: stored, services: options } =
      await readMaterialContext(api, businessId, appointmentId);
    setServices(options);
    setReceipt(stored);
    setOpened(true);
    if (stored) {
      setPending(null);
      setReview(null);
    } else if (!pending && !products) {
      await loadProducts();
    }
  }
  const slots = services.length ? services.map((x) => x.serviceId) : [""];
  const keyFor = (id: string, serviceId = active?.serviceId ?? "") =>
    serviceId + ":" + id;
  const total = (id: string) =>
    materialTotal(slots.map((slot) => amounts[keyFor(id, slot)] ?? ""));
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
    if (!reason.trim() || items.length < 1 || items.length > 50) {
      setNotice("Sarf açıklaması ve 1–50 ürün gerekiyor.");
      return;
    }
    setNotice("");
    setReview({ reason: reason.trim(), items });
  }
  async function save(payload: AppointmentConsumptionInput) {
    setPending(payload);
    setNotice("");
    try {
      const stored = await recordAppointmentMaterials(
        api,
        businessId,
        appointmentId,
        payload,
      );
      setReceipt(stored);
      setPending(null);
      setReview(null);
    } catch (error) {
      if (
        !(error instanceof ApiError) ||
        ![400, 404, 409].includes(error.status)
      )
        throw error;
      const stored = await readAppointmentMaterials(
        api,
        businessId,
        appointmentId,
      );
      setReceipt(stored);
      setPending(null);
      setReview(null);
      if (!stored) {
        setNotice(
          "Sarf kaydedilmedi. Stokları ve miktarları yeniden kontrol edin.",
        );
      }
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
            {receipt.noMaterials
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
                Number(line.quantityAfter) <= Number(used.lowStockThreshold);
              return (
                <li key={(line.serviceId ?? "") + ":" + line.productId}>
                  {line.serviceName ??
                    (line.serviceId ? label(line.serviceId) : "")}
                  {line.serviceId ? " · " : ""}
                  {line.productName} · {line.quantity} {unit[line.unit]} · Sarf
                  sonrası stok {line.quantityAfter}
                  {low && (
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
                {
                  products?.items.find((item) => item.id === line.productId)
                    ?.name
                }{" "}
                · {line.quantity}
              </li>
            ))}
          </ul>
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
                {products.items
                  .filter(
                    (product) =>
                      product.isActive && Number(product.stockQuantity) > 0,
                  )
                  .map((product) => (
                    <p key={product.id}>
                      <label>
                        {product.name} · Stok {product.stockQuantity}{" "}
                        {unit[product.unit]}
                        <input
                          aria-label={`${product.name} sarf miktarı`}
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
                        {businessInventory.stockPreview(
                          businessId,
                          product,
                          {
                            direction: "OUT",
                            quantity:
                              total(product.id) === "0"
                                ? ""
                                : total(product.id),
                          },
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
