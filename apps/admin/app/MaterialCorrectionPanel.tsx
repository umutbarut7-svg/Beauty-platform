"use client";
import { useRef, useState } from "react";
import styles from "./material-correction.module.css";
import {
  ApiError,
  formatMinorUnits,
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
    <div className={styles.panel} aria-label="Sarf düzeltme">
      {message && (
        <p className={styles.notice} role="status">
          {message}
        </p>
      )}
      {!state ? (
        <button
          type="button"
          disabled={busy}
          onClick={() => void run(() => refresh())}
        >
          Sarfı düzelt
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
              <h6>Onaydan önce kontrol edin</h6>
              <ul className={styles.rows}>
                {preview.lines.map((line) => {
                  const item = state.items.find(
                    (item) => item.movementId === line.movementId,
                  );
                  return (
                    <li key={line.movementId} className={styles.line}>
                      <div>
                        <strong>
                          {item?.productName}
                          {item?.colorCode ? " · " + item.colorCode : ""}
                        </strong>
                        <small>{item?.serviceName}</small>
                      </div>
                      <div className={styles.amount}>
                        <strong>
                          {line.before} → {line.after} {units[line.unit]}
                        </strong>
                        <small>
                          Stok {line.direction === "IN" ? "+" : "−"}
                          {line.difference} {units[line.unit]}
                        </small>
                      </div>
                    </li>
                  );
                })}
              </ul>
              <div className={styles.stock}>
                <h6>Güncel stok → Onay sonrası</h6>
                <ul className={styles.rows}>
                  {preview.products.map((product) => (
                    <li key={product.productId} className={styles.line}>
                      <span>
                        {
                          state.items.find(
                            (item) => item.productId === product.productId,
                          )?.productName
                        }
                      </span>
                      <strong className={styles.amount}>
                        {product.stockBefore} → {product.stockAfter}{" "}
                        {units[product.unit]}
                      </strong>
                    </li>
                  ))}
                </ul>
              </div>
              {preview.costPreview?.status === "AVAILABLE" &&
                (() => {
                  const cost = preview.costPreview;
                  const money = (value: string) =>
                    formatMinorUnits(value, cost.currency, cost.minorUnit);
                  return (
                    <div className={styles.stock}>
                      <h6>Sarf maliyeti · {cost.currency}</h6>
                      <ul className={styles.rows}>
                        {cost.products.map((product) => {
                          const item = state.items.find(
                            (item) => item.productId === product.productId,
                          );
                          return (
                            <li key={product.productId} className={styles.line}>
                              <span>
                                {item?.productName}
                                {item?.colorCode ? " · " + item.colorCode : ""}
                              </span>
                              <strong className={styles.amount}>
                                {money(product.beforeMinor)} →{" "}
                                {money(product.afterMinor)}
                              </strong>
                            </li>
                          );
                        })}
                        <li className={styles.line}>
                          <strong>Toplam</strong>
                          <strong className={styles.amount}>
                            {money(cost.beforeMinor)} → {money(cost.afterMinor)}
                          </strong>
                        </li>
                        <li className={styles.line}>
                          <span>Maliyet farkı</span>
                          <strong className={styles.amount}>
                            {money(cost.deltaMinor)}
                          </strong>
                        </li>
                      </ul>
                      <p className={styles.note}>
                        İlk fişin kayıtlı maliyetleri. Ürünlere dağıtılan
                        yuvarlama toplamı korur.
                      </p>
                    </div>
                  );
                })()}
              {preview.costPreview?.status === "UNAVAILABLE" && (
                <p role="status" className={styles.note}>
                  Maliyet veya para birimi doğrulanamadı; maliyet toplamı
                  gösterilmiyor.
                </p>
              )}
              <p className={styles.reason}>
                <strong>Gerekçe:</strong> {preview.reason}
              </p>
              <p className={preview.available ? styles.note : styles.notice}>
                {preview.available
                  ? "Maliyet ilk fişin birim maliyetiyle güncellenir. Tahsilat ve prim değişmez."
                  : "Stok sınırı aşılıyor; bu liste onaylanamaz."}
              </p>
              <div className={styles.actions}>
                <button
                  type="button"
                  disabled={busy || !preview.available}
                  onClick={() => void run(() => save(preview))}
                >
                  Düzeltmeyi onayla
                </button>
                <button
                  className={styles.secondary}
                  type="button"
                  disabled={busy}
                  onClick={() => setPreview(undefined)}
                >
                  Miktarları düzenle
                </button>
              </div>
            </>
          ) : (
            <>
              {state.items.length ? (
                <>
                  {state.items.map((line) => (
                    <label className={styles.line} key={line.movementId}>
                      <span>
                        <strong>
                          {line.productName}
                          {line.colorCode ? " · " + line.colorCode : ""}
                        </strong>
                        <small>{line.serviceName}</small>
                        {line.originalQuantity !== line.quantity && (
                          <small>
                            İlk sarf: {line.originalQuantity} {units[line.unit]}
                          </small>
                        )}
                      </span>
                      <span className={styles.quantity}>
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
                        <span>{units[line.unit]}</span>
                      </span>
                    </label>
                  ))}
                  <label className={styles.reason}>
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
                className={styles.secondary}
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
            <details className={styles.history}>
              <summary>Düzeltme geçmişi ({state.revision})</summary>
              {state.history.map((entry) => (
                <div className={styles.entry} key={entry.operationId}>
                  <p>
                    {new Date(entry.createdAt).toLocaleString("tr-TR")} ·{" "}
                    {entry.reason}
                  </p>
                  <ul>
                    {entry.lines.map((line) => {
                      const item = state.items.find(
                        (item) => item.movementId === line.movementId,
                      );
                      return (
                        <li className={styles.line} key={line.movementId}>
                          <span>
                            <strong>
                              {item?.productName}
                              {item?.colorCode ? " · " + item.colorCode : ""}
                            </strong>
                            <small>{item?.serviceName}</small>
                          </span>
                          <strong className={styles.amount}>
                            {line.before} → {line.after} {units[line.unit]}
                          </strong>
                        </li>
                      );
                    })}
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
