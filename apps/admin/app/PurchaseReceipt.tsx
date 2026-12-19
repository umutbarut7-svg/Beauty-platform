"use client";

import { useRef, useState } from "react";
import {
  findPurchaseStockProducts,
  b2bVariantLabel,
  b2bQuoteVariantLabel,
  purchaseQuantity,
  receivePurchase,
  recordAgreedPurchase,
  type B2BQuote,
  type MvpApiClient,
} from "@beauty-platform/types";

export function PurchaseReceipt({
  api,
  businessId,
  quote,
  busy,
  run,
  onSaved,
}: {
  api: MvpApiClient;
  businessId: string;
  quote: B2BQuote;
  busy: boolean;
  run: (action: () => Promise<void>) => Promise<void>;
  onSaved: (quote: B2BQuote) => void;
}) {
  const [query, setQuery] = useState(quote.sku);
  const [products, setProducts] = useState<Awaited<
    ReturnType<typeof findPurchaseStockProducts>
  > | null>(null);
  const [productId, setProductId] = useState("");
  const [quantity, setQuantity] = useState("");
  const pending = useRef<{ quantity: string; key: string } | null>(null);
  const ordered =
    quote.orderRecordedAt && typeof quote.receivedQuantity === "string";
  const complete =
    ordered &&
    purchaseQuantity(quote.receivedQuantity!) ===
      purchaseQuantity(quote.quantity);
  return (
    <section aria-label="Sipariş ve teslimat">
      <h5>Sipariş ve teslimat</h5>
      <p>{b2bQuoteVariantLabel(quote)}</p>
      <p>Tedarikçinin belirtmediği bilgileri ve fiziksel ürünü kontrol edin.</p>
      {ordered ? (
        <>
          <p>
            {quote.receivedQuantity} / {quote.quantity} teslim alındı.
          </p>
          {!complete && (
            <>
              <label>
                Teslim alınan miktar
                <input
                  inputMode="decimal"
                  value={quantity}
                  onChange={(e) => setQuantity(e.target.value)}
                  disabled={busy}
                  maxLength={16}
                />
              </label>
              <button
                type="button"
                disabled={busy || !quantity.trim()}
                onClick={() =>
                  void run(async () => {
                    const value = quantity.trim().replace(",", ".");
                    if (!pending.current || pending.current.quantity !== value)
                      pending.current = {
                        quantity: value,
                        key: crypto.randomUUID(),
                      };
                    const next = await receivePurchase(
                      api,
                      businessId,
                      quote,
                      value,
                      pending.current.key,
                    );
                    pending.current = null;
                    onSaved(next);
                  })
                }
              >
                Teslimatı stok girişine işle
              </button>
            </>
          )}
        </>
      ) : (
        <>
          <label>
            İşletmemdeki ürün adı veya stok kodu
            <input
              disabled={busy}
              value={query}
              maxLength={120}
              onChange={(e) => {
                setQuery(e.target.value);
                setProducts(null);
                setProductId("");
              }}
            />
          </label>
          <button
            type="button"
            disabled={busy}
            onClick={() =>
              void run(async () => {
                setProducts(
                  await findPurchaseStockProducts(
                    api,
                    businessId,
                    quote,
                    query.trim(),
                  ),
                );
                setProductId("");
              })
            }
          >
            Teslimatın gireceği ürünü bul
          </button>
          {products &&
            (!products.length ? (
              <p>
                Bu birim ve belirtilen varyantla eşleşen aktif stok ürünü
                bulunamadı.
              </p>
            ) : (
              <label>
                Stok ürünü
                <select
                  value={productId}
                  disabled={busy}
                  onChange={(e) => setProductId(e.target.value)}
                >
                  <option value="">Ürün seçin</option>
                  {products.map((product) => (
                    <option key={product.id} value={product.id}>
                      {product.name} · {b2bVariantLabel(product)}
                    </option>
                  ))}
                </select>
              </label>
            ))}
          {productId && (
            <button
              type="button"
              disabled={busy}
              onClick={() => {
                if (
                  !window.confirm(
                    "Fiziksel ürünü ve varyantı kontrol ettiniz mi? Daha önce anlaştığınız siparişi iç kayda eklemek istiyor musunuz?",
                  )
                )
                  return;
                void run(async () =>
                  onSaved(
                    await recordAgreedPurchase(
                      api,
                      businessId,
                      quote,
                      productId,
                    ),
                  ),
                );
              }}
            >
              Anlaşılmış siparişi kaydet
            </button>
          )}
        </>
      )}
    </section>
  );
}
