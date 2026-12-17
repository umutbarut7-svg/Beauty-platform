"use client";
import { useRef, useState } from "react";
import {
  ApiError,
  confirmMaterialCorrection,
  findMaterialCorrection,
  previewMaterialCorrection,
  readMaterialCorrections,
  type MaterialCorrectionHistory,
  type MaterialCorrectionPreview,
  type MvpApiClient,
} from "@beauty-platform/types";

const units = { G: "g", ML: "ml", UNIT: "adet" };
export function MaterialCorrectionPanel({
  api,
  businessId,
  appointmentId,
  busy,
  run,
  onUpdated,
}: {
  api: MvpApiClient;
  businessId: string;
  appointmentId: string;
  busy: boolean;
  run: (action: () => Promise<void>) => Promise<void>;
  onUpdated: () => Promise<void>;
}) {
  const [state, setState] = useState<MaterialCorrectionHistory>();
  const [values, setValues] = useState<Record<string, string>>({});
  const [reason, setReason] = useState("");
  const [preview, setPreview] = useState<MaterialCorrectionPreview>();
  const [pending, setPending] = useState<MaterialCorrectionPreview>();
  const [retry, setRetry] = useState(false);
  const [message, setMessage] = useState("");
  const lock = useRef(false),
    rejected = useRef(false);
  async function refresh(check = pending) {
    const next = await readMaterialCorrections(api, businessId, appointmentId);
    setState(next);
    if (check) {
      const found = findMaterialCorrection(next, check);
      if (
        found ||
        next.expectedOperationId !== check.input.expectedOperationId
      ) {
        await onUpdated();
        setPending(undefined);
        setPreview(undefined);
        setValues({});
        setReason("");
        setRetry(false);
        setMessage(
          found
            ? "Düzeltme kayıtlı. Stok ve maliyet güncellendi."
            : "Başka bir düzeltme bulundu. Güncel miktarları kontrol edin.",
        );
      } else if (rejected.current) {
        setPending(undefined);
        setPreview(undefined);
        setRetry(false);
        setMessage("Düzeltme reddedildi. Stok farkını yeniden önizleyin.");
      } else {
        setRetry(true);
        setMessage(
          "Bu düzeltme henüz görünmüyor. Aynı onayı yeniden gönderebilirsiniz.",
        );
      }
    }
  }
  async function prepare() {
    if (!state || pending) return;
    setMessage("");
    try {
      setPreview(await previewMaterialCorrection(api, state, values, reason));
    } catch (error) {
      setMessage(
        error instanceof Error ? error.message : "Önizleme alınamadı.",
      );
    }
  }
  async function save(command: MaterialCorrectionPreview) {
    if (lock.current) return;
    lock.current = true;
    rejected.current = false;
    setPending(command);
    setRetry(false);
    setMessage("");
    try {
      await confirmMaterialCorrection(api, command);
      setMessage("Onay alındı, kayıt kontrol ediliyor.");
    } catch (error) {
      rejected.current =
        error instanceof ApiError &&
        [400, 403, 404, 409].includes(error.status);
      setMessage(
        "Onay sonucu henüz doğrulanmadı. Kayıt durumunu kontrol edin.",
      );
    }
    try {
      await refresh(command);
    } catch {
      setMessage(
        "Kayıt durumu okunamadı. Aynı işlem korunuyor; önce geçmişi kontrol edin.",
      );
    } finally {
      lock.current = false;
    }
  }
  async function more() {
    if (!state?.nextBefore || pending) return;
    const page = await readMaterialCorrections(
      api,
      businessId,
      appointmentId,
      state.nextBefore,
    );
    if (page.expectedOperationId !== state.expectedOperationId) {
      setState(undefined);
      setValues({});
      setPreview(undefined);
      setMessage("Kayıt değişti. Güncel düzeltmeyi açın.");
      return;
    }
    setState({ ...page, history: [...state.history, ...page.history] });
  }
  return (
    <div aria-label="Sarf düzeltme">
      {message && <p role="status">{message}</p>}
      {!state ? (
        <button
          type="button"
          disabled={busy}
          onClick={() => void run(() => refresh())}
        >
          Sarfı düzelt / geçmişi gör
        </button>
      ) : (
        <>
          {pending ? (
            <>
              <p>Sonuç doğrulanmadan başka düzeltme yapılamaz.</p>
              <button
                type="button"
                disabled={busy}
                onClick={() => void run(() => refresh())}
              >
                Kayıt durumunu kontrol et
              </button>
              {retry && (
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => void run(() => save(pending))}
                >
                  Aynı onayı yeniden gönder
                </button>
              )}
            </>
          ) : preview ? (
            <>
              <h6>Stok farkı</h6>
              <ul>
                {preview.lines.map((line) => (
                  <li key={line.movementId}>
                    {
                      state.items.find(
                        (item) => item.movementId === line.movementId,
                      )?.productName
                    }{" "}
                    · {line.before} → {line.after} {units[line.unit]} ·{" "}
                    {line.direction === "IN" ? "+" : "−"}
                    {line.difference}
                  </li>
                ))}
              </ul>
              <ul>
                {preview.products.map((product) => (
                  <li key={product.productId}>
                    {
                      state.items.find(
                        (item) => item.productId === product.productId,
                      )?.productName
                    }
                    : stok {product.stockBefore} → {product.stockAfter}{" "}
                    {units[product.unit]}
                  </li>
                ))}
              </ul>
              <p>
                {preview.available
                  ? "Maliyet ilk sarf fişindeki birim maliyetle güncellenir. Tahsilat ve prim değişmez."
                  : "Stok sınırı aşılıyor; bu liste onaylanamaz."}
              </p>
              <button
                type="button"
                disabled={busy || !preview.available}
                onClick={() => void run(() => save(preview))}
              >
                Düzeltmeyi onayla
              </button>
              <button
                type="button"
                disabled={busy}
                onClick={() => setPreview(undefined)}
              >
                Miktarları düzenle
              </button>
            </>
          ) : (
            <>
              {state.items.length ? (
                <>
                  {state.items.map((line) => (
                    <label key={line.movementId}>
                      {line.serviceName} · {line.productName}
                      {line.colorCode ? " · " + line.colorCode : ""} (
                      {units[line.unit]})
                      <input
                        aria-label={
                          line.serviceName +
                          " " +
                          line.productName +
                          " yeni miktar"
                        }
                        inputMode="decimal"
                        disabled={busy}
                        value={values[line.movementId] ?? line.quantity}
                        maxLength={16}
                        onChange={(event) =>
                          setValues((old) => ({
                            ...old,
                            [line.movementId]: event.target.value,
                          }))
                        }
                      />
                      {line.originalQuantity !== line.quantity && (
                        <small>İlk sarf: {line.originalQuantity}</small>
                      )}
                    </label>
                  ))}
                  <label>
                    Düzeltme gerekçesi
                    <input
                      value={reason}
                      disabled={busy}
                      maxLength={200}
                      onChange={(event) => setReason(event.target.value)}
                    />
                  </label>
                  <button
                    type="button"
                    disabled={busy || !reason.trim()}
                    onClick={() => void run(prepare)}
                  >
                    Stok farkını önizle
                  </button>
                </>
              ) : (
                <p>İlk fişte düzeltilecek ürün yok.</p>
              )}
              <button
                type="button"
                disabled={busy}
                onClick={() => {
                  setState(undefined);
                  setValues({});
                  setReason("");
                  setMessage("");
                }}
              >
                Kapat
              </button>
            </>
          )}
          {state.history.length > 0 && (
            <details>
              <summary>Düzeltme geçmişi ({state.revision})</summary>
              {state.history.map((entry) => (
                <div key={entry.operationId}>
                  <p>
                    {new Date(entry.createdAt).toLocaleString("tr-TR")} ·{" "}
                    {entry.reason}
                  </p>
                  <ul>
                    {entry.lines.map((line) => (
                      <li key={line.movementId}>
                        {
                          state.items.find(
                            (item) => item.movementId === line.movementId,
                          )?.productName
                        }{" "}
                        · {line.before} → {line.after} {units[line.unit]}
                      </li>
                    ))}
                  </ul>
                </div>
              ))}
              {state.nextBefore && (
                <button
                  type="button"
                  disabled={busy || !!pending}
                  onClick={() => void run(more)}
                >
                  Önceki düzeltmeler
                </button>
              )}
            </details>
          )}
        </>
      )}
    </div>
  );
}
