"use client";
import { ProductThumbnail } from "./ProductThumbnail";
import { useFirstRead, Glyph } from "./DailyBoard";

import { PurchaseReceipt } from "./PurchaseReceipt";
import { useEffect, useRef, useState } from "react";
import {
  b2bEstimate,
  b2bCatalogSearchParams,
  validateCatalogPage,
  b2bQuoteBelongsTo,
  verifyB2BQuoteReceipt,
  b2bVariantLabel,
  b2bQuoteVariantLabel,
  b2bVariantKey,
  verifyB2BRequestedVariant,
} from "@beauty-platform/types";
import type {
  B2BProduct,
  B2BQuote,
  B2BQuoteSide,
  B2BSupplier,
  MvpApiClient,
  ProductPage,
  SupplierKind,
  SupplierProfile,
} from "@beauty-platform/types";

const kinds: Record<SupplierKind, string> = {
  BRAND: "Marka",
  MANUFACTURER: "Üretici",
  DISTRIBUTOR: "Distribütör",
  WHOLESALER: "Toptancı",
};
const units = { UNIT: "adet", ML: "ml", G: "g" };
const statuses: Record<B2BQuote["status"], string> = {
  REQUESTED: "Yanıt bekliyor",
  QUOTED: "Fiyat teklifi geldi",
  DECLINED: "Reddedildi",
  CANCELLED: "İptal edildi",
};
type Props = {
  api: MvpApiClient;
  businessId: string;
  busy: boolean;
  run: (action: () => Promise<void>) => Promise<void>;
  restockNeed?: { query: string; unit: B2BProduct["unit"] };
};

function append<T extends { id: string }>(
  prior: ProductPage<T> | null,
  next: ProductPage<T>,
) {
  const seen = new Set(prior?.items.map((item) => item.id));
  return {
    items: [
      ...(prior?.items ?? []),
      ...next.items.filter((item) => !seen.has(item.id)),
    ],
    nextCursor: next.nextCursor,
  };
}

export function BusinessB2B({
  api,
  businessId,
  busy: parentBusy,
  run,
  restockNeed,
}: Props) {
  const base = `/businesses/${businessId}/b2b`;
  const [query, setQuery] = useState(restockNeed?.query ?? "");
  const [searchMode, setSearchMode] = useState<"supplier" | "product">(
    restockNeed ? "product" : "supplier",
  );
  const [catalogFilter, setCatalogFilter] = useState({
    query: restockNeed?.query ?? "",
    mode: restockNeed ? ("product" as const) : ("supplier" as const),
    unit: restockNeed?.unit,
  });
  function clearCatalog() {
    setSuppliers(null);
    setSupplier(null);
    setProducts(null);
    setProduct(null);
    setQuantity("");
    setNote("");
  }
  const [suppliers, setSuppliers] = useState<ProductPage<B2BSupplier> | null>(
    null,
  );
  const [supplier, setSupplier] = useState<B2BSupplier | null>(null);
  const [products, setProducts] = useState<ProductPage<B2BProduct> | null>(
    null,
  );
  const [product, setProduct] = useState<B2BProduct | null>(null);
  const [quantity, setQuantity] = useState("");
  const estimate = product && b2bEstimate(product, quantity);
  const [note, setNote] = useState("");
  const requests = useRef(new Map<string, string>());
  const [side, setSide] = useState<B2BQuoteSide>("BUYER");
  const [quotes, setQuotes] = useState<ProductPage<B2BQuote> | null>(null);
  const [quote, setQuote] = useState<B2BQuote | null>(null);
  const [replyPrice, setReplyPrice] = useState("");
  const [replyCurrency, setReplyCurrency] = useState("");
  const [replyNote, setReplyNote] = useState("");
  const [profile, setProfile] = useState<SupplierProfile | null | undefined>();
  const [kind, setKind] = useState<SupplierKind | "">("");
  const [description, setDescription] = useState("");
  const [listed, setListed] = useState(false);
  const [notice, setNotice] = useState("");
  const quoteHeading = useRef<HTMLHeadingElement>(null);
  const productsHeading = useRef<HTMLHeadingElement>(null);
  const quantityInput = useRef<HTMLInputElement>(null);
  useEffect(() => {
    if (quote) quoteHeading.current?.focus();
  }, [quote]);
  useEffect(() => {
    if (supplier) productsHeading.current?.focus();
  }, [supplier]);
  useEffect(() => {
    if (product) quantityInput.current?.focus();
  }, [product]);

  function showReceipt(receipt: B2BQuote, party: B2BQuoteSide) {
    setQuotes((page) =>
      side === party && page
        ? {
            ...page,
            items: page.items.map((item) =>
              item.id === receipt.id ? receipt : item,
            ),
          }
        : null,
    );
    setSide(party);
    setQuote(receipt);
    setReplyPrice("");
    setReplyCurrency("");
    setReplyNote("");
  }

  const button = (label: string, action: () => Promise<void>) => (
    <button type="button" disabled={busy} onClick={() => void run(action)}>
      {label}
    </button>
  );

  async function search(prior: ProductPage<B2BSupplier> | null = null) {
    const filter = prior
      ? catalogFilter
      : { query, mode: searchMode, unit: restockNeed?.unit };
    const params = b2bCatalogSearchParams(
      filter,
      "suppliers",
      prior?.nextCursor,
    );
    const next = await api.request<ProductPage<B2BSupplier>>(
      `${base}/suppliers?${params}`,
    );
    validateCatalogPage(next, "suppliers", prior?.nextCursor);
    setSuppliers(append(prior, next));
    setCatalogFilter(filter);
    if (!prior) {
      setSupplier(null);
      setProducts(null);
      setProduct(null);
    }
  }

  async function readProducts(
    selected: B2BSupplier,
    prior: ProductPage<B2BProduct> | null = null,
  ) {
    const params = b2bCatalogSearchParams(
      catalogFilter,
      "products",
      prior?.nextCursor,
    );
    const next = await api.request<ProductPage<B2BProduct>>(
      `${base}/suppliers/${selected.id}/products?${params}`,
    );
    validateCatalogPage(next, "products", prior?.nextCursor);
    setSupplier(selected);
    setProducts(append(prior, next));
    if (!prior) setProduct(null);
  }

  async function readQuotes(
    selected: B2BQuoteSide,
    prior: ProductPage<B2BQuote> | null = null,
  ) {
    const params = new URLSearchParams({ side: selected });
    if (prior?.nextCursor) params.set("after", prior.nextCursor);
    const next = await api.request<ProductPage<B2BQuote>>(
      `${base}/quotes?${params}`,
    );
    const scoped = next.items.every((item) =>
      b2bQuoteBelongsTo(item, businessId, selected),
    );
    if (!scoped) throw new Error("Teklif kapsamı doğrulanamadı.");
    setSide(selected);
    setQuotes(append(prior, next));
    if (!prior) setQuote(null);
  }

  async function requestQuote() {
    if (!supplier || !product) return;
    const amount = quantity.trim().replace(",", ".");
    if (
      !/^(?:0|[1-9]\d{0,11})(?:\.\d{1,3})?$/.test(amount) ||
      Number(amount) <= 0 ||
      (product.unit === "UNIT" && /\.\d*[1-9]/.test(amount))
    ) {
      setNotice("Pozitif miktar girin. Adet biriminde tam sayı kullanın.");
      return;
    }
    const payload = {
      supplierBusinessId: supplier.id,
      productId: product.id,
      quantity: amount,
      expectedVariant: b2bVariantKey(product),
      note: note.trim(),
    };
    const attempt = JSON.stringify(payload);
    const idempotencyKey =
      requests.current.get(attempt) ?? "b2b-" + crypto.randomUUID();
    requests.current.set(attempt, idempotencyKey);
    const receipt = await api.request<B2BQuote>(`${base}/quotes`, "POST", {
      ...payload,
      idempotencyKey,
    });
    verifyB2BQuoteReceipt(receipt, businessId, "BUYER", {
      supplierBusinessId: supplier.id,
      productId: product.id,
    });
    verifyB2BRequestedVariant(receipt, product);
    requests.current.delete(attempt);
    setProduct(null);
    setQuantity("");
    setNote("");
    setNotice("Teklif talebi kaydedildi.");
    showReceipt(receipt, "BUYER");
  }

  async function reply(action: "QUOTE" | "DECLINE") {
    if (!quote) return;
    const unitPrice = replyPrice.trim().replace(",", ".");
    const currency = replyCurrency.trim().toUpperCase();
    if (
      action === "QUOTE" &&
      (!/^\d{1,10}(?:\.\d{1,2})?$/.test(unitPrice) ||
        !/^[A-Z]{3}$/.test(currency))
    ) {
      setNotice("Birim fiyatı ve üç harfli para birimini kontrol edin.");
      return;
    }
    const receipt = await api.request<B2BQuote>(
      `${base}/quotes/${quote.id}/reply`,
      "POST",
      {
        expectedRevision: quote.revision,
        action,
        ...(action === "QUOTE" ? { unitPrice, currency } : {}),
        note: replyNote.trim(),
      },
    );
    verifyB2BQuoteReceipt(receipt, businessId, "SUPPLIER", {
      id: quote.id,
      revision: quote.revision + 1,
      status: action === "QUOTE" ? "QUOTED" : "DECLINED",
    });
    showReceipt(receipt, "SUPPLIER");
    setNotice(
      action === "QUOTE" ? "Fiyat teklifi kaydedildi." : "Talep reddedildi.",
    );
  }

  async function loadProfile() {
    const next = await api.request<SupplierProfile | null>(`${base}/profile`);
    if (next && next.businessId !== businessId)
      throw new Error("Tedarikçi profili kapsamı doğrulanamadı.");
    setProfile(next ?? null);
    setKind(next?.kind ?? "");
    setDescription(next?.description ?? "");
    setListed(next?.isListed ?? false);
  }

  const initial = useFirstRead(() => search());
  const initialQuotes = useFirstRead(async () => {
    if (!restockNeed) await readQuotes("BUYER");
  });
  const busy =
    parentBusy || initial === "reading" || initialQuotes === "reading";
  return (
    <section aria-label="Tedarikçiler ve teklifler">
      {initial === "failed" && !suppliers && (
        <p role="alert">Tedarikçiler alınamadı. Tekrar arayabilirsin.</p>
      )}
      {initialQuotes === "failed" && !quotes && (
        <p role="alert">Alım talepleri alınamadı. Tekrar deneyin.</p>
      )}
      {initial === "reading" && <p role="status">Kayıtlar hazırlanıyor…</p>}
      <div className="oz-kicker">
        <Glyph name="bag" />
        Satın alma
      </div>
      <h3 id="business-suppliers-heading" tabIndex={-1}>
        B2B Merkezi
      </h3>
      <p>Tedarik, teklif ve siparişlerini tek yerden yönet.</p>
      <div className="oz-b2b-actions">
        {(
          [
            ["Pazar", "business-market", "bag"],
            ["Teklif ve sipariş", "business-quotes", "box"],
            ["Firma profili", "business-supplier-profile", "people"],
          ] as const
        ).map(([label, id, icon]) => (
          <button
            type="button"
            key={id}
            onClick={() => {
              if (id === "business-market" && supplier) {
                setSupplier(null);
                setProducts(null);
                setProduct(null);
                setQuantity("");
                setNote("");
              }
              document.getElementById(id)?.focus();
            }}
          >
            <Glyph name={icon} />
            <span>{label}</span>
          </button>
        ))}
      </div>
      {notice && <p role="status">{notice}</p>}
      {quotes && (
        <div className="oz-directory oz-b2b-summary">
          {[
            [
              "Yanıt bekleyen",
              quotes.items.filter((q) => q.status === "REQUESTED").length,
            ],
            [
              "Fiyat gelen",
              quotes.items.filter(
                (q) => q.status === "QUOTED" && !q.orderRecordedAt,
              ).length,
            ],
            [
              "Sipariş",
              quotes.items.filter(
                (q) => q.orderRecordedAt && q.status === "QUOTED",
              ).length,
            ],
          ].map(([label, count]) => (
            <article key={label}>
              <small>
                {side === "BUYER" ? "Alımlarım" : "Gelen talepler"}
                {quotes.nextCursor ? " · yüklenenler" : ""}
              </small>
              <strong>{count}</strong>
              <p>{label}</p>
            </article>
          ))}
        </div>
      )}
      <h4 id="business-market" tabIndex={-1}>
        Tedarikçi bul
      </h4>
      <div hidden={!!supplier}>
        {!restockNeed && (
          <div className="oz-b2b-filters">
            {(["supplier", "product"] as const).map((mode) => (
              <button
                type="button"
                key={mode}
                disabled={busy}
                aria-pressed={searchMode === mode}
                onClick={() => {
                  if (mode === searchMode) return;
                  setSearchMode(mode);
                  clearCatalog();
                }}
              >
                {mode === "supplier" ? "Tedarikçi" : "Ürün / SKU"}
              </button>
            ))}
          </div>
        )}
        {restockNeed && <p>Stok birimi · {units[restockNeed.unit]}</p>}
        <form
          onSubmit={(event) => {
            event.preventDefault();
            void run(() => search());
          }}
        >
          <label>
            {searchMode === "product"
              ? "Ürün adı veya stok kodu"
              : "Tedarikçi adı"}
            <input
              value={query}
              maxLength={120}
              disabled={busy}
              onChange={(event) => {
                setQuery(event.target.value);
                clearCatalog();
              }}
            />
          </label>
          <button disabled={busy}>Tedarikçileri ara</button>
        </form>
      </div>
      {suppliers && suppliers.items.length === 0 && (
        <p>Açık tedarikçi profili bulunamadı.</p>
      )}
      <div className="oz-directory oz-b2b-cards">
        {!supplier &&
          suppliers?.items.map((item) => (
            <article key={item.id}>
              <div className="oz-b2b-identity">
                <span className="oz-b2b-symbol">
                  <Glyph name="people" />
                </span>
                <div>
                  <h4>{item.name}</h4>
                  <small>
                    {kinds[item.supplierProfile.kind]} ·{" "}
                    {item.isVerified ? "Doğrulanmış" : "Doğrulama bekliyor"}
                  </small>
                </div>
              </div>
              {item.supplierProfile.description && (
                <p>{item.supplierProfile.description}</p>
              )}
              {button(item.name + " ürünlerini aç", () => readProducts(item))}
            </article>
          ))}
      </div>
      {!supplier &&
        suppliers?.nextCursor &&
        button("Diğer tedarikçileri yükle", () => search(suppliers))}
      {supplier && (
        <button
          type="button"
          disabled={busy}
          onClick={() => {
            setSupplier(null);
            setProducts(null);
            setProduct(null);
            setQuantity("");
            setNote("");
            document.getElementById("business-market")?.focus();
          }}
        >
          Tedarikçi listesine dön
        </button>
      )}
      {supplier && (
        <div>
          <h4 ref={productsHeading} tabIndex={-1}>
            {supplier.name} · Ürünler
          </h4>
          {!!catalogFilter.query.trim() && catalogFilter.mode === "product" && (
            <p>Aranan ürün · {catalogFilter.query.trim()}</p>
          )}
          {products?.items.length === 0 && (
            <p>Bu aramaya uygun B2B ürünü bulunamadı.</p>
          )}
          <div className="oz-directory oz-b2b-cards">
            {(product ? [product] : products?.items)?.map((item) => (
              <article key={item.id}>
                <ProductThumbnail data={item.b2bThumbnail} name={item.name} />
                <div className="oz-b2b-identity">
                  <span className="oz-b2b-symbol">
                    <Glyph name="box" />
                  </span>
                  <div>
                    <h4>{item.name}</h4>
                    <small>{b2bVariantLabel(item)}</small>
                  </div>
                </div>
                {item.description && <p>{item.description}</p>}
                <strong className="oz-b2b-price">
                  {new Intl.NumberFormat("tr-TR", {
                    style: "currency",
                    currency: item.currency,
                    maximumFractionDigits: 4,
                  }).format(Number(item.price))}{" "}
                  / {units[item.unit]}
                </strong>
                <button
                  type="button"
                  disabled={busy}
                  aria-pressed={item.id === product?.id}
                  aria-label={
                    item.name + " · " + b2bVariantLabel(item) + " · Teklif iste"
                  }
                  onClick={() => {
                    if (product?.id === item.id) return;
                    setProduct(item);
                    setQuantity("");
                    setNote("");
                  }}
                >
                  {item.name} için teklif iste
                </button>
              </article>
            ))}
          </div>
          {!product &&
            products?.nextCursor &&
            button("Diğer ürünleri yükle", () =>
              readProducts(supplier, products),
            )}
          {product && (
            <button
              type="button"
              disabled={busy}
              onClick={() => {
                setProduct(null);
                setQuantity("");
                setNote("");
                productsHeading.current?.focus();
              }}
            >
              Ürün listesine dön
            </button>
          )}
          {product && (
            <form
              onSubmit={(event) => {
                event.preventDefault();
                void run(requestQuote);
              }}
            >
              <label>
                Miktar ({units[product.unit]}){" "}
                <input
                  ref={quantityInput}
                  required
                  inputMode="decimal"
                  disabled={busy}
                  maxLength={16}
                  value={quantity}
                  onChange={(event) => setQuantity(event.target.value)}
                />
              </label>
              <div aria-live="polite">
                {estimate && (
                  <strong className="oz-b2b-price">
                    Tahmini katalog tutarı · {estimate}
                  </strong>
                )}
                {estimate && <p>Kesin fiyatı tedarikçi teklifinde belirtir.</p>}
              </div>{" "}
              <label>
                Tedarikçiye not{" "}
                <textarea
                  disabled={busy}
                  maxLength={1000}
                  value={note}
                  onChange={(event) => setNote(event.target.value)}
                />
              </label>
              <p>
                Talep yalnızca fiyat teklifi ister; ödeme veya stok rezervasyonu
                oluşturmaz.
              </p>
              <button disabled={busy}>Teklif talebini gönder</button>
            </form>
          )}
        </div>
      )}
      <h4 id="business-quotes" tabIndex={-1}>
        Teklifler ve siparişler
      </h4>
      <p>Siparişin durumunu ve teslimatı görmek için ürünü seçin.</p>
      {button("Alımlarım", () => readQuotes("BUYER"))}
      {button("Gelen talepler", () => readQuotes("SUPPLIER"))}
      {quotes && (
        <p>
          {side === "BUYER" ? "Gönderilen talepler" : "Gelen talepler"}
          {quotes.items.length === 0 && " · Kayıt yok"}
        </p>
      )}
      {quotes?.items.map((item) => (
        <div className="oz-guide" key={item.id}>
          <p>
            <b>{item.productName}</b> · {b2bQuoteVariantLabel(item)} ·{" "}
            {item.quantity} {units[item.unit]} ·{" "}
            {item.orderRecordedAt ? "Sipariş · " : ""}
            {statuses[item.status]} · {item.buyer.name} → {item.supplier.name}
          </p>
          <button
            type="button"
            disabled={busy}
            aria-pressed={item.id === quote?.id}
            onClick={() => {
              setQuote(item);
              setReplyPrice("");
              setReplyCurrency("");
              setReplyNote("");
            }}
          >
            {item.productName} talebini aç
          </button>
        </div>
      ))}
      {quotes?.nextCursor &&
        button("Diğer talepleri yükle", () => readQuotes(side, quotes))}
      {quote && (
        <div>
          <h4 ref={quoteHeading} tabIndex={-1}>
            {quote.productName} · {statuses[quote.status]}
          </h4>
          <p>{b2bQuoteVariantLabel(quote)}</p>
          {quote.buyerNote && <p>Alıcı notu: {quote.buyerNote}</p>}
          {quote.supplierNote && <p>Tedarikçi notu: {quote.supplierNote}</p>}
          {quote.quotedUnitPrice !== null && quote.currency && (
            <p>
              Teklif: {quote.quotedUnitPrice} {quote.currency} /{" "}
              {units[quote.unit]}
            </p>
          )}
          {side === "BUYER" && quote.status === "QUOTED" && (
            <PurchaseReceipt
              key={quote.id + ":" + quote.revision}
              api={api}
              businessId={businessId}
              quote={quote}
              run={run}
              busy={busy}
              onSaved={(saved) => showReceipt(saved, "BUYER")}
            />
          )}
          {side === "BUYER" &&
            Number(quote.receivedQuantity ?? 0) === 0 &&
            (quote.status === "REQUESTED" || quote.status === "QUOTED") &&
            button(
              quote.orderRecordedAt
                ? "Sipariş kaydını iptal et"
                : "Talebi iptal et",
              async () => {
                const receipt = await api.request<B2BQuote>(
                  `${base}/quotes/${quote.id}/cancel`,
                  "POST",
                  {
                    expectedRevision: quote.revision,
                  },
                );
                verifyB2BQuoteReceipt(receipt, businessId, "BUYER", {
                  id: quote.id,
                  revision: quote.revision + 1,
                  status: "CANCELLED",
                });
                showReceipt(receipt, "BUYER");
                setNotice("Teklif talebi iptal edildi.");
              },
            )}
          {side === "SUPPLIER" && quote.status === "REQUESTED" && (
            <div>
              <label>
                Birim fiyat{" "}
                <input
                  inputMode="decimal"
                  maxLength={13}
                  disabled={busy}
                  value={replyPrice}
                  onChange={(event) => setReplyPrice(event.target.value)}
                />
              </label>
              <label>
                Para birimi{" "}
                <input
                  maxLength={3}
                  disabled={busy}
                  value={replyCurrency}
                  onChange={(event) => setReplyCurrency(event.target.value)}
                />
              </label>
              <label>
                Alıcıya not{" "}
                <textarea
                  maxLength={1000}
                  disabled={busy}
                  value={replyNote}
                  onChange={(event) => setReplyNote(event.target.value)}
                />
              </label>
              {button("Fiyat teklifini kaydet", () => reply("QUOTE"))}
              {button("Talebi reddet", () => reply("DECLINE"))}
            </div>
          )}
        </div>
      )}
      <h4 id="business-supplier-profile" tabIndex={-1}>
        Tedarikçi profilim
      </h4>
      {button("Profili yükle", loadProfile)}
      {profile !== undefined && (
        <form
          onSubmit={(event) => {
            event.preventDefault();
            if (!kind) return;
            void run(async () => {
              await api.request(`${base}/profile`, "PATCH", {
                kind,
                description: description.trim(),
                isListed: listed,
                ...(profile ? { expectedRevision: profile.revision } : {}),
              });
              setNotice("Tedarikçi profili kaydedildi.");
              await loadProfile();
            });
          }}
        >
          <label>
            Firma türü{" "}
            <select
              disabled={busy}
              required
              value={kind}
              onChange={(event) =>
                setKind(event.target.value as SupplierKind | "")
              }
            >
              <option value="">Firma türünü seçin</option>
              {Object.entries(kinds).map(([value, label]) => (
                <option key={value} value={value}>
                  {label}
                </option>
              ))}
            </select>
          </label>
          <label>
            Profil açıklaması{" "}
            <textarea
              disabled={busy}
              maxLength={2000}
              value={description}
              onChange={(event) => setDescription(event.target.value)}
            />
          </label>
          <label>
            <input
              type="checkbox"
              disabled={busy}
              checked={listed}
              onChange={(event) => setListed(event.target.checked)}
            />{" "}
            B2B tedarikçi listesinde göster
          </label>
          <button disabled={busy || !kind}>Profili kaydet</button>
        </form>
      )}
    </section>
  );
}
