"use client";
import { useState } from "react";
import {
  businessInventory as inventory,
  formatMinorUnits,
  openingConfirmed,
  prepareVerifiedSupplyOpening,
  recountSupply,
  supplyReview,
  type OpeningConfirmation,
  type ProductImportRow,
} from "@beauty-platform/types";

type Review = ReturnType<typeof supplyReview> & {
  products: ProductImportRow[];
};
type CountEdit = { sku: string; count: string; loose: string };
function reviewOpening(source: string, baseline?: Review["origin"]): Review {
  const value = inventory.previewSupplyOpening(source);
  return { products: value.products, ...supplyReview(value, baseline) };
}

export function SupplyOpeningPanel({
  businessId,
  actorId,
  busy,
  onConfirm,
}: {
  businessId: string;
  actorId: string;
  busy: boolean;
  onConfirm: (command: inventory.ConfirmedProductImport) => Promise<void>;
}) {
  const scope = JSON.stringify([actorId, businessId]);
  const [open, setOpen] = useState(false);
  const [source, setSource] = useState("");
  const [review, setReview] = useState<Review>();
  const [edit, setEdit] = useState<CountEdit>();
  const [confirmation, setConfirmation] = useState<OpeningConfirmation>();
  const [message, setMessage] = useState("");
  const confirmed = openingConfirmed(confirmation, scope, source);
  function preview() {
    setConfirmation(undefined);
    setMessage("");
    try {
      setReview(reviewOpening(source, review?.origin));
    } catch (cause) {
      setReview(undefined);
      setMessage(
        cause instanceof Error
          ? cause.message
          : "Açılış satırlarını kontrol edin.",
      );
    }
  }
  function openCount(product: ProductImportRow) {
    if (!review) return;
    const index = review.products.findIndex((row) => row.sku === product.sku);
    if (index < 0) return;
    const rows = source.replace(/\r\n?/g, "\n").replace(/\n+$/, "").split("\n");
    const cells = rows[index]?.split("\t");
    if (!cells || cells.length < 5) return;
    setConfirmation(undefined);
    setMessage("");
    setEdit({
      sku: product.sku,
      count: cells[2]?.trim() ?? "",
      loose: cells[5]?.trim() ?? "",
    });
  }
  function saveCount() {
    if (!edit || !review) return;
    try {
      const { input, ...opening } = recountSupply(
        source,
        edit.sku,
        edit.count,
        edit.loose,
      );
      setReview({
        products: opening.products,
        ...supplyReview(opening, review.origin),
      });
      setSource(input);
      setConfirmation(undefined);
      setEdit(undefined);
      setMessage("");
    } catch (cause) {
      setMessage(
        cause instanceof Error
          ? cause.message
          : "Sayım miktarını kontrol edin.",
      );
    }
  }
  return (
    <section aria-label="Sarf ürünü açılış sayımı">
      <button
        type="button"
        disabled={busy}
        aria-expanded={open}
        onClick={() => {
          setOpen(!open);
          setConfirmation(undefined);
          setEdit(undefined);
        }}
      >
        {open ? "Sarf açılış taslağını kapat" : "Sarf ürünü açılış sayımı"}
      </button>
      {open && (
        <>
          <p>
            Önceden hazırlanmış sarf tablosundan başlıksız en fazla 50 satır:
            ürün kodu, ürün adı, kapalı paket/adet, birim paket/adet alış tutarı
            (TL), paket net gramı veya ADET, açık gram (isteğe bağlı). VARYANT
            sütunlarını olduğu gibi koruyun.
          </p>
          <label>
            Özel açılış tablosu
            <textarea
              rows={5}
              maxLength={50000}
              disabled={busy || !!edit}
              value={source}
              onChange={(event) => {
                setSource(event.target.value);
                setReview(undefined);
                setConfirmation(undefined);
                setMessage("");
              }}
            />
          </label>
          <button
            type="button"
            disabled={busy || !!edit || !source.trim()}
            onClick={preview}
          >
            Açılış taslağını önizle
          </button>
          {message && <p role="alert">{message}</p>}
          {review && (
            <>
              <div className="oz-stock-movement">
                <h4>Açılış mutabakatı</h4>
                <p>Kapalı paket ve adet alış toplamı · {review.purchase}</p>
                <p>Açık gramların değeri · {review.openValue}</p>
                <p>
                  <strong>Fiziksel sayım değeri · {review.counted}</strong>
                </p>
                <p>
                  Kayıtlı gram maliyetiyle toplam · {review.converted}
                  {review.rounding
                    ? " · Yuvarlama farkı: " + review.rounding
                    : " · Yuvarlama farkı yok"}
                </p>
                {review.changed > 0 && (
                  <p role="status">
                    İlk önizleme:{" "}
                    {formatMinorUnits(review.origin.minor, "TRY", 2)} · Sayım
                    farkı: {review.deltaMinor.startsWith("-") ? "" : "+"}
                    {formatMinorUnits(review.deltaMinor, "TRY", 2)} ·{" "}
                    {review.changed} ürün değişti.
                  </p>
                )}
              </div>
              {review.products.map((product) => (
                <article className="oz-stock-movement" key={product.sku}>
                  <h4>
                    {product.name} · {product.sku}
                  </h4>
                  <p>
                    {[
                      product.brand,
                      product.seriesName,
                      product.modelName,
                      product.colorCode,
                      product.lengthCm ? product.lengthCm + " cm" : undefined,
                    ]
                      .filter(Boolean)
                      .join(" · ")}
                  </p>
                  <p>
                    Sayılan toplam: {product.openingQuantity}{" "}
                    {product.unit === "UNIT" ? "adet" : "g"}
                    {product.packageNetQuantity
                      ? " · Paket neti: " + product.packageNetQuantity + " g"
                      : ""}
                    {review.looseGrams[product.sku]
                      ? " · Açık: " + review.looseGrams[product.sku] + " g"
                      : ""}
                  </p>
                  <p>
                    Birim alış maliyeti: {product.unitCost} TL/
                    {product.unit === "UNIT" ? "adet" : "g"}
                  </p>
                  {review.origin.quantities.get(product.sku) !==
                    product.openingQuantity && (
                    <p>
                      İlk sayım: {review.origin.quantities.get(product.sku)}
                    </p>
                  )}
                  {edit?.sku === product.sku ? (
                    <>
                      <label>
                        {product.unit === "UNIT"
                          ? "Fiziksel adet"
                          : "Kapalı paket adedi"}
                        <input
                          inputMode="numeric"
                          maxLength={12}
                          value={edit.count}
                          disabled={busy}
                          onChange={(event) =>
                            setEdit({ ...edit, count: event.target.value })
                          }
                        />
                      </label>
                      {product.unit !== "UNIT" && (
                        <label>
                          Ölçülen açık gram
                          <input
                            inputMode="decimal"
                            maxLength={16}
                            value={edit.loose}
                            disabled={busy}
                            onChange={(event) =>
                              setEdit({ ...edit, loose: event.target.value })
                            }
                          />
                        </label>
                      )}
                      <button type="button" disabled={busy} onClick={saveCount}>
                        Sayımı düzelt ve yeniden hesapla
                      </button>
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() => setEdit(undefined)}
                      >
                        Vazgeç
                      </button>
                    </>
                  ) : (
                    <button
                      type="button"
                      disabled={busy || !!edit}
                      onClick={() => openCount(product)}
                    >
                      Sayımı düzelt
                    </button>
                  )}
                </article>
              ))}
              {!edit && (
                <>
                  <label>
                    <input
                      type="checkbox"
                      checked={confirmed}
                      disabled={busy}
                      onChange={(event) =>
                        setConfirmation(
                          event.target.checked ? { scope, source } : undefined,
                        )
                      }
                    />
                    Fiziksel sayımı tamamladım; kapalı paket, açık gram, adet ve
                    maliyet önizlemesini kontrol ettim.
                  </label>
                  <button
                    type="button"
                    disabled={busy || !confirmed}
                    onClick={() => {
                      if (!openingConfirmed(confirmation, scope, source))
                        return;
                      try {
                        const command = prepareVerifiedSupplyOpening(
                          businessId,
                          crypto.randomUUID(),
                          scope,
                          source,
                          review.products,
                          confirmation,
                        );
                        if (
                          window.confirm(
                            "Gösterilen kalıcı özel ürün kartları, açılış miktarları ve maliyetleri kaydedilsin mi?",
                          )
                        )
                          void onConfirm(command);
                      } catch (cause) {
                        setConfirmation(undefined);
                        setMessage(
                          cause instanceof Error
                            ? cause.message
                            : "Açılış kaydı doğrulanamadı.",
                        );
                      }
                    }}
                  >
                    Onaylanan açılış stoklarını kaydet
                  </button>
                </>
              )}
            </>
          )}
        </>
      )}
    </section>
  );
}
