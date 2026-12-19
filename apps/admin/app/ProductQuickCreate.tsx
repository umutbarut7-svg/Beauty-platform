"use client";
import { useState } from "react";
import {
  emptyProductDraft,
  previewNewProduct,
  type NewProductDraft,
} from "@beauty-platform/types";

type Preview = ReturnType<typeof previewNewProduct>;
const units = { UNIT: "Adet", G: "Gram", ML: "Mililitre" };
export function ProductQuickCreate({
  initialSku,
  currency,
  canWriteCost,
  busy,
  onConfirm,
}: {
  initialSku?: string;
  currency: string;
  canWriteCost: boolean;
  busy: boolean;
  onConfirm: (preview: Preview) => Promise<void>;
}) {
  const [open, setOpen] = useState(false);
  const [draft, setDraft] = useState(() => ({
    ...emptyProductDraft(),
    sku: initialSku ?? "",
  }));
  const [preview, setPreview] = useState<Preview>();
  const [error, setError] = useState("");
  function change<K extends keyof NewProductDraft>(
    key: K,
    value: NewProductDraft[K],
  ) {
    setDraft((current) => ({
      ...current,
      [key]: value,
      ...(key === "unit" && value === "UNIT" ? { packageNet: "" } : {}),
    }));
    setPreview(undefined);
    setError("");
  }
  const field = (
    key: Exclude<keyof NewProductDraft, "unit">,
    label: string,
    maxLength: number,
    decimal = false,
  ) => (
    <label>
      {label}
      <input
        value={draft[key]}
        maxLength={maxLength}
        inputMode={decimal ? "decimal" : "text"}
        autoComplete="off"
        disabled={busy}
        onChange={(event) => change(key, event.target.value)}
      />
    </label>
  );
  function validate() {
    try {
      const next = previewNewProduct(draft, canWriteCost, currency);
      setPreview(next);
      setError("");
    } catch (cause) {
      setPreview(undefined);
      setError(
        cause instanceof Error
          ? cause.message
          : "Ürün bilgilerini kontrol edin.",
      );
    }
  }
  return (
    <section aria-label="Hızlı yeni ürün kartı">
      <button
        type="button"
        disabled={busy}
        aria-expanded={open}
        onClick={() => {
          setOpen(!open);
          setPreview(undefined);
          setError("");
        }}
      >
        {open ? "Yeni ürün kartını kapat" : "Yeni ürün ekle"}
      </button>
      {open && (
        <>
          <p>
            Ürün önce sıfır stokla, yalnız işletmene özel açılır. Fiziksel
            sayımı ayrı stok hareketiyle kaydet.
          </p>
          {field("sku", "Barkod veya ürün kodu", 64)}
          {field("name", "Ürün adı", 120)}
          {field("brand", "Marka", 120)}
          {field("seriesName", "Seri", 80)}
          {field("modelName", "Model", 80)}
          {field("colorCode", "Renk kodu", 40)}
          {field("lengthCm", "Uzunluk (cm, ör. 50–65)", 12)}
          <label>
            Stok takip birimi
            <select
              value={draft.unit}
              disabled={busy}
              onChange={(event) =>
                change("unit", event.target.value as NewProductDraft["unit"])
              }
            >
              {Object.entries(units).map(([value, label]) => (
                <option value={value} key={value}>
                  {label}
                </option>
              ))}
            </select>
          </label>
          {draft.unit !== "UNIT" &&
            field(
              "packageNet",
              "Paket net miktarı (" + units[draft.unit] + ")",
              24,
              true,
            )}
          {field("price", "Satış fiyatı (" + currency + ")", 20, true)}
          {field("threshold", "Kritik stok eşiği", 20, true)}
          {canWriteCost &&
            field("cost", "Birim alış maliyeti (" + currency + ")", 24, true)}
          {error && <p role="alert">{error}</p>}
          {!preview ? (
            <button type="button" disabled={busy} onClick={validate}>
              Ürünü önizle
            </button>
          ) : (
            <article className="oz-stock-movement">
              <h4>
                {preview.row.name} · {preview.row.sku}
              </h4>
              <p>
                {[
                  preview.row.brand,
                  preview.row.seriesName,
                  preview.row.modelName,
                  preview.row.colorCode
                    ? "Renk " + preview.row.colorCode
                    : undefined,
                  preview.row.lengthCm
                    ? preview.row.lengthCm + " cm"
                    : undefined,
                  units[preview.row.unit],
                  preview.row.packageNetQuantity
                    ? "Paket neti " + preview.row.packageNetQuantity
                    : undefined,
                ]
                  .filter(Boolean)
                  .join(" · ")}
              </p>
              <p>
                Satış: {preview.row.price} {preview.row.currency} · Kritik eşik:{" "}
                {preview.row.lowStockThreshold}
              </p>
              {canWriteCost && (
                <p>
                  Birim alış:{" "}
                  {preview.row.unitCost === undefined
                    ? "Belirtilmedi"
                    : preview.row.unitCost + " " + preview.row.currency}
                </p>
              )}
              <p>0 stok · Müşteriye kapalı · Henüz kayıt yok</p>
              <button
                type="button"
                disabled={busy}
                onClick={() => void onConfirm(preview)}
              >
                Ürünü onayla ve ekle
              </button>
            </article>
          )}
        </>
      )}
    </section>
  );
}
