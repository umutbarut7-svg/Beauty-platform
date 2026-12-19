"use client";
import { useState } from "react";
import { businessInventory as inventory } from "@beauty-platform/types";

const units = { UNIT: "adet", G: "g", ML: "ml" };
export function PhysicalStockCount({
  product,
  busy,
  onClose,
  onConfirm,
}: {
  product: inventory.ScopedProduct;
  busy: boolean;
  onClose: () => void;
  onConfirm: (command: inventory.ConfirmedStockMovement) => Promise<void>;
}) {
  const [packaged, setPackaged] = useState(false);
  const [total, setTotal] = useState("");
  const [wholePackages, setWhole] = useState("");
  const [looseQuantity, setLoose] = useState("0");
  const [error, setError] = useState("");
  const [preview, setPreview] =
    useState<ReturnType<typeof inventory.physicalStockCount>>();
  const unit = units[product.unit];
  function invalidate() {
    setPreview(undefined);
    setError("");
  }
  function calculate() {
    try {
      setPreview(
        inventory.physicalStockCount(
          product.businessId,
          product,
          packaged ? { wholePackages, looseQuantity } : { total },
        ),
      );
      setError("");
    } catch (cause) {
      setPreview(undefined);
      setError(cause instanceof Error ? cause.message : "Sayımı kontrol edin.");
    }
  }
  return (
    <article>
      <h4 id="business-stock-movement" tabIndex={-1}>
        {product.name} · Fiziksel sayım
      </h4>
      <p>
        Kayıtlı stok: {product.stockQuantity} {unit}. Sayılan gerçek toplamı
        gir; yalnız fark kaydedilir.
      </p>
      {product.unit !== "UNIT" && product.packageNetQuantity && (
        <label>
          <input
            type="checkbox"
            checked={packaged}
            disabled={busy}
            onChange={(event) => {
              setPackaged(event.target.checked);
              invalidate();
            }}
          />
          Kapalı paket ve açık miktarı ayrı say
        </label>
      )}
      {packaged ? (
        <>
          <p>
            Bir kapalı paket: {product.packageNetQuantity} {unit}
          </p>
          <label>
            Kapalı paket adedi
            <input
              inputMode="numeric"
              maxLength={12}
              value={wholePackages}
              disabled={busy}
              onChange={(event) => {
                setWhole(event.target.value);
                invalidate();
              }}
            />
          </label>
          <label>
            Açık miktar ({unit})
            <input
              inputMode="decimal"
              maxLength={16}
              value={looseQuantity}
              disabled={busy}
              onChange={(event) => {
                setLoose(event.target.value);
                invalidate();
              }}
            />
          </label>
        </>
      ) : (
        <label>
          Sayılan toplam ({unit})
          <input
            inputMode={product.unit === "UNIT" ? "numeric" : "decimal"}
            maxLength={16}
            value={total}
            disabled={busy}
            onChange={(event) => {
              setTotal(event.target.value);
              invalidate();
            }}
          />
        </label>
      )}
      {error && <p role="alert">{error}</p>}
      <button type="button" disabled={busy} onClick={calculate}>
        Sayım farkını önizle
      </button>
      {preview && (
        <>
          <p role="status">
            Kayıtlı: {preview.before} {unit} · Sayılan: {preview.counted} {unit}
          </p>
          {preview.command ? (
            <>
              <p>
                {preview.command.direction === "IN" ? "Giriş" : "Çıkış"}:{" "}
                {preview.command.quantity} {unit}
              </p>
              <button
                type="button"
                disabled={busy}
                onClick={() => {
                  const command = preview.command;
                  if (
                    command &&
                    window.confirm(
                      "Fiziksel sayımı tamamladınız mı? Yalnız gösterilen fark işlem geçmişine kaydedilecektir.",
                    )
                  )
                    void onConfirm(command);
                }}
              >
                Sayım farkını onayla ve kaydet
              </button>
            </>
          ) : (
            <p>Fark yok. Stok hareketi oluşturulmayacak.</p>
          )}
        </>
      )}
      <button type="button" disabled={busy} onClick={onClose}>
        Kapat
      </button>
    </article>
  );
}
