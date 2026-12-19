"use client";
import { SupplyOpeningPanel } from "./SupplyOpeningPanel";
import { PhysicalStockCount } from "./PhysicalStockCount";
import { ProductQuickCreate } from "./ProductQuickCreate";
import { ProductBarcodeCapture } from "./ProductBarcodeCapture";
import { prepareThumbnail, ProductThumbnail } from "./ProductThumbnail";
import { useFirstRead, Bars, Glyph } from "./DailyBoard";
import { useEffect, useMemo, useState } from "react";
import {
  businessInventory as inventory,
  ApiError,
  parseProductRows,
  productVariantLabel,
  type ProductImportRow,
  type MvpApiClient,
  type InventoryUnit,
} from "@beauty-platform/types";
type Props = {
  actorId?: string | undefined;
  currency: string;
  canWriteCost: boolean;
  api: MvpApiClient;
  businessId: string;
  timezone: string;
  onRestock: (query: string, unit: InventoryUnit) => void;
  busy: boolean;
  run: (action: () => Promise<void>) => Promise<void>;
};
const units = { UNIT: "adet", ML: "ml", G: "g" };
const stockStatusLabels = {
  available: "Stok mevcut",
  low: "Kritik stok",
  empty: "Stok tükendi",
  inactive: "Pasif",
};
function date(value: string, zone: string) {
  try {
    return new Intl.DateTimeFormat("tr-TR", {
      dateStyle: "short",
      timeStyle: "short",
      timeZone: zone,
    }).format(new Date(value));
  } catch {
    return "Tarih doğrulanamadı";
  }
}
export function BusinessInventory({
  actorId,
  currency,
  canWriteCost,
  api,
  businessId,
  timezone,
  onRestock,
  busy: parentBusy,
  run,
}: Props) {
  const [page, setPage] = useState<Awaited<
    ReturnType<typeof inventory.readProducts>
  > | null>(null);
  const [selected, setSelected] = useState<inventory.ScopedProduct | null>(
    null,
  );
  const [lowOnly, setLowOnly] = useState(false);
  const [skuSearch, setSkuSearch] = useState("");
  const [appliedSku, setAppliedSku] = useState<string | null>(null);

  const [recent, setRecent] = useState<inventory.RecentStockMovement[] | null>(
    null,
  );
  const [recentFailed, setRecentFailed] = useState(false);
  const [moreRecent, setMoreRecent] = useState(false);
  const [cost, setCost] = useState<{
    product: inventory.ProductCost;
    amount: string;
    currency: string;
  } | null>(null);
  const [edit, setEdit] = useState<inventory.ProductEdit | null>(null);
  const [notice, setNotice] = useState("");
  const [counting, setCounting] = useState(false);
  const [stockDraft, setStockDraft] = useState<inventory.StockDraft | null>(
      null,
    ),
    [pending, setPending] = useState<inventory.ConfirmedStockMovement | null>(
      null,
    );
  const [history, setHistory] = useState<Awaited<
    ReturnType<typeof inventory.readMovements>
  > | null>(null);
  const [paste, setPaste] = useState(""),
    [preview, setPreview] = useState<ProductImportRow[]>([]);
  const [pendingImport, setPendingImport] =
    useState<inventory.ConfirmedProductImport | null>(null);
  const [importNotice, setImportNotice] = useState("");
  const btn = (title: string, action: () => Promise<void>) => (
    <button type="button" disabled={busy} onClick={() => void run(action)}>
      {title}
    </button>
  );
  function focusStockPanel(panel: "history" | "edit" | "movement") {
    requestAnimationFrame(() =>
      document.getElementById("business-stock-" + panel)?.focus(),
    );
  }
  async function loadRecent() {
    setRecent(null);
    setRecentFailed(false);
    try {
      setRecent(await inventory.readRecentMovements(api, businessId));
    } catch {
      setRecentFailed(true);
    }
  }
  async function findSku(input = skuSearch) {
    const sku = input.trim();
    setCost(null);
    setSelected(null);
    setHistory(null);
    setEdit(null);
    setStockDraft(null);
    setPage(null);
    setLowOnly(false);
    setAppliedSku(sku);
    const product = await inventory.readProductBySku(api, businessId, sku);
    setPage({ items: product ? [product] : [], nextCursor: null });
  }
  async function load(more = false, lowStock = lowOnly) {
    if (!more) setAppliedSku(null);

    if (!more) setLowOnly(lowStock);
    setCost(null);
    if (more && !page?.nextCursor) return;
    const prior = more ? page : null;
    if (!more) setPage(null);
    setSelected(null);
    setHistory(null);
    setEdit(null);
    setStockDraft(null);
    const next = await inventory.readProducts(
      api,
      businessId,
      prior?.nextCursor ?? undefined,
      lowStock,
    );
    const seen = new Set(prior?.items.map((p) => p.id) ?? []);
    setPage({
      items: [
        ...(prior?.items ?? []),
        ...next.items.filter((p) => !seen.has(p.id)),
      ],
      nextCursor: next.nextCursor,
    });
  }
  async function movements(more = false, product = selected) {
    if (!product || (more && !history?.nextCursor)) return;
    const prior = more ? history : null;
    setHistory(null);
    const next = await inventory.readMovements(
      api,
      businessId,
      product.id,
      prior?.nextCursor ?? undefined,
    );
    const seen = new Set(prior?.items.map((m) => m.id) ?? []);
    setHistory({
      items: [
        ...(prior?.items ?? []),
        ...next.items.filter((m) => !seen.has(m.id)),
      ],
      nextCursor: next.nextCursor,
    });
  }
  const [retryKey, setRetryKey] = useState<string>();
  async function submitStock(
    command: inventory.ConfirmedStockMovement,
    lookup = false,
  ) {
    setRetryKey(undefined);
    setRecent(null);
    setPending(command);
    setStockDraft(null);
    setPage(null);
    setSelected(null);
    setHistory(null);
    setEdit(null);
    setNotice(
      "Stok işleminin sonucu henüz doğrulanmadı. Aynı işlem anahtarı dışında tekrar göndermeyin.",
    );
    const receipt = await (
      lookup ? inventory.readStockMovementReceipt : inventory.postStockMovement
    )(api, businessId, command).catch((error: unknown) => {
      if (!lookup || !(error instanceof ApiError && error.status === 404))
        throw error;
      setRetryKey(command.idempotencyKey);
      setNotice(
        "Makbuz bulunamadı. Yeni kayıt gönderilmedi. Yeniden göndermeden önce mevcut stoku kontrol edin.",
      );
      return null;
    });
    if (!receipt) return;
    setPending(null);
    setNotice(
      "Stok hareketi kaydedildi. İşlem sonrası stok: " + receipt.quantityAfter,
    );
    await (appliedSku !== null ? findSku(appliedSku) : load());
  }
  async function submitImport(
    command: inventory.ConfirmedProductImport,
    lookup = false,
  ) {
    setRetryKey(undefined);
    setRecent(null);
    setPendingImport(command);
    setPreview([]);
    setPage(null);
    setSelected(null);
    setHistory(null);
    setEdit(null);
    setStockDraft(null);
    setImportNotice(
      "Toplu kayıt sonucu henüz doğrulanmadı. Aynı işlemle yeniden doğrulayabilirsiniz.",
    );
    const items = await (
      lookup ? inventory.readProductImportReceipt : inventory.postProductImport
    )(api, businessId, command).catch((error: unknown) => {
      if (!lookup || !(error instanceof ApiError && error.status === 404))
        throw error;
      setRetryKey(command.idempotencyKey);
      setImportNotice(
        "Makbuz bulunamadı. Yeni kayıt gönderilmedi. Yeniden göndermeden önce mevcut stoku kontrol edin.",
      );
      return null;
    });
    if (!items) return;
    setPendingImport(null);
    setPaste("");
    setImportNotice(items.length + " ürün kaydedildi.");
    if (items.length === 1 && items[0]) {
      setSkuSearch(items[0].sku);
      await findSku(items[0].sku);
    } else {
      await (appliedSku !== null ? findSku(appliedSku) : load());
    }
  }
  const initial = useFirstRead(async () => {
    await Promise.all([load(false, false), loadRecent()]);
  });
  const busy = parentBusy || initial === "reading";
  return (
    <section aria-label="Ürün ve stok yönetimi">
      {initial === "failed" && !page && (
        <p role="alert">
          Stoklar alınamadı. Bağlantıyı kontrol edip tekrar deneyin.
        </p>
      )}
      {initial === "reading" && <p role="status">Kayıtlar hazırlanıyor…</p>}
      <h3 id="business-stock-heading" tabIndex={-1}>
        Ürünler ve stok
      </h3>
      <p>
        Ürün bilgilerini ve hareket geçmişini işletme kapsamında yönetin. Stok
        giriş ve çıkışlarını mevcut miktar ve işlem geçmişine göre onaylayın.
      </p>
      {actorId && (
        <MyProofs
          api={api}
          actorId={actorId}
          businessId={businessId}
          timezone={timezone}
        />
      )}
      {btn(lowOnly ? "Tüm ürünler" : "Stokları yenile", async () => {
        setNotice("");
        await Promise.all([load(false, false), loadRecent()]);
      })}
      {btn("Eksilen stokları göster", () => load(false, true))}
      <label>
        Barkod veya ürün kodu
        <input
          value={skuSearch}
          maxLength={64}
          disabled={busy}
          autoComplete="off"
          onChange={(e) => setSkuSearch(e.target.value)}
          onKeyDown={(event) => {
            if (event.key === "Enter" && !busy && skuSearch.trim()) {
              event.preventDefault();
              void run(() => findSku());
            }
          }}
        />
      </label>
      {btn("Ürünü bul", findSku)}
      <ProductBarcodeCapture
        busy={busy}
        run={run}
        onCode={async (code) => {
          setSkuSearch(code);
          await findSku(code);
        }}
      />
      {appliedSku !== null &&
        btn("Tüm ürünlere dön", async () => {
          setSkuSearch("");
          await load(false, false);
        })}

      {actorId && page && !selected && !pending && !pendingImport && (
        <ProductQuickCreate
          key={businessId + ":" + (appliedSku ?? "")}
          initialSku={
            appliedSku !== null && page.items.length === 0
              ? appliedSku
              : undefined
          }
          currency={currency}
          canWriteCost={canWriteCost}
          busy={busy}
          onConfirm={(draft) =>
            run(async () => {
              if (!actorId || pending || pendingImport) return;
              if (!canWriteCost && draft.row.unitCost !== undefined)
                throw new Error(
                  "Maliyet için finans yönetimi yetkisi gerekiyor.",
                );
              const command = inventory.prepareProductImport(
                businessId,
                crypto.randomUUID(),
                draft.paste,
              );
              if (
                command.products.length !== 1 ||
                command.products[0]?.openingQuantity !== "0"
              )
                throw new Error("Yeni ürün sıfır stokla kaydedilmelidir.");
              if (
                await inventory.readProductBySku(api, businessId, draft.row.sku)
              ) {
                setImportNotice(
                  "Bu ürün kodu zaten kayıtlı. Mevcut ürünü açın.",
                );
                setSkuSearch(draft.row.sku);
                await findSku(draft.row.sku);
                return;
              }
              await submitImport(command);
            })
          }
        />
      )}
      <section aria-label="Son stok hareketleri">
        <h4>Son stok hareketleri</h4>
        {btn(recent ? "Hareketleri yenile" : "Hareketleri getir", loadRecent)}
        {recentFailed && <p role="alert">Son hareketler alınamadı.</p>}
        {recent && !recent.length && <p>Henüz kayıtlı hareket yok.</p>}
        {recent?.slice(0, moreRecent ? 10 : 3).map((entry) => (
          <article className="oz-stock-movement" key={entry.id}>
            <strong>
              {entry.product.name}
              {entry.product.colorCode ? " · " + entry.product.colorCode : ""}
            </strong>
            <p>
              {entry.product.sku} ·{" "}
              {entry.labelSource === "CATALOG" ? "Güncel kart" : "İşlem kaydı"}{" "}
              · {date(entry.createdAt, timezone)}
            </p>
            <p>
              {entry.direction === "IN" ? "+" : "−"}
              {entry.quantity} {units[entry.product.unit]} · İşlem bakiyesi:{" "}
              {entry.quantityBefore} → {entry.quantityAfter}
            </p>
          </article>
        ))}
        {!!recent && recent.length > 3 && (
          <button type="button" onClick={() => setMoreRecent(!moreRecent)}>
            {moreRecent
              ? "Daha az göster"
              : "Son " + recent.length + " hareket"}
          </button>
        )}
      </section>
      {notice && <p role="status">{notice}</p>}
      {pending && (
        <article>
          <h4>Sonucu doğrulanmamış stok işlemi</h4>
          <p>
            {pending.direction === "IN" ? "Giriş" : "Çıkış"} ·{" "}
            {pending.quantity} {units[pending.unit]} · {pending.reason}
          </p>
          {btn("Aynı işlem anahtarıyla sonucu doğrula", () =>
            submitStock(pending, true),
          )}
          {retryKey === pending.idempotencyKey &&
            btn("Aynı stok hareketini yeniden gönder", () =>
              submitStock(pending),
            )}
          <button
            type="button"
            disabled={busy}
            onClick={() => {
              if (
                window.confirm(
                  "İşlem kaydedilmiş olabilir. Yeni işlemden önce hareket geçmişini ve güncel stoku kontrol edeceğinizi onaylıyor musunuz?",
                )
              ) {
                setPending(null);
                setNotice(
                  "Yeni stok işlemi öncesinde ilgili ürünün hareket geçmişini kontrol edin.",
                );
              }
            }}
          >
            Geçmişi kontrol etmek için beklemeyi kapat
          </button>
        </article>
      )}
      {importNotice && <p role="status">{importNotice}</p>}
      {pendingImport && (
        <p role="alert">
          Bekleyen toplu kayıt var. Sonucu Toplu ürün ekle bölümünde kontrol
          edin.
        </p>
      )}
      {actorId &&
        canWriteCost &&
        currency === "TRY" &&
        !pending &&
        !pendingImport && (
          <SupplyOpeningPanel
            businessId={businessId}
            actorId={actorId}
            busy={busy}
            onConfirm={(command) =>
              run(async () => {
                if (
                  !actorId ||
                  !canWriteCost ||
                  currency !== "TRY" ||
                  pending ||
                  pendingImport ||
                  command.businessId !== businessId
                )
                  return;
                await submitImport(command);
              })
            }
          />
        )}
      <details open={pendingImport ? true : undefined}>
        <summary
          style={{
            minHeight: 44,
            paddingBlock: 12,
            cursor: "pointer",
            fontWeight: 600,
          }}
        >
          Toplu ürün ekle
        </summary>
        <p>
          Başlık olmadan en fazla 50 satır yapıştırın. İlk yedi sütun ürün kodu,
          ad, marka, fiyat, para birimi, birim (UNIT / ML / G) ve düşük stok
          eşiğidir. Ardından açılış miktarını ve birim maliyeti
          ekleyebilirsiniz. Maliyet ürünün para birimindedir ve finans yetkisi
          gerektirir. Boş miktar sıfır, boş maliyet bilinmiyor kabul edilir.
          Dokuzuncu sütundan sonra VARYANT, renk kodu, model, seri, uzunluk (cm)
          ve net paket miktarı (g / ml) ekleyebilirsiniz. Boş hücreleri koruyun.
          Ürünler işletmeye özel kaydedilir.
        </p>

        {pendingImport ? (
          <>
            <p>
              Bekleyen toplu kayıt: {pendingImport.products.length} ürün ·{" "}
              {pendingImport.products.map((p) => p.sku).join(", ")}
            </p>
            {btn("Aynı toplu işlemle sonucu doğrula", () =>
              submitImport(pendingImport, true),
            )}
            {retryKey === pendingImport.idempotencyKey &&
              btn("Aynı toplu kaydı yeniden gönder", () =>
                submitImport(pendingImport),
              )}
            <button
              type="button"
              disabled={busy}
              onClick={() => {
                if (
                  window.confirm(
                    "Ürünler eklenmiş olabilir. Yeni işlemden önce mevcut ürün kodlarını kontrol edeceğinizi onaylıyor musunuz?",
                  )
                ) {
                  setPendingImport(null);
                  setImportNotice("Mevcut ürün kodlarını kontrol edin.");
                }
              }}
            >
              Bekleyen işlem ekranını kapat
            </button>
          </>
        ) : (
          <>
            <label>
              Ürün tablosu
              <textarea
                rows={6}
                maxLength={50000}
                disabled={busy || !!pending}
                value={paste}
                onChange={(e) => {
                  setPaste(e.target.value);
                  setPreview([]);
                  setImportNotice("");
                }}
              />
            </label>
            <button
              type="button"
              disabled={busy || !!pending || !paste.trim()}
              onClick={() => {
                try {
                  setPreview(parseProductRows(paste));
                  setImportNotice("");
                } catch (error) {
                  setPreview([]);
                  setImportNotice(
                    error instanceof Error
                      ? error.message
                      : "Ürün listesini kontrol edin.",
                  );
                }
              }}
            >
              Ürünleri önizle
            </button>
            {!!preview.length && (
              <>
                <p>
                  {preview.some((row) => Number(row.openingQuantity ?? "0") > 0)
                    ? "Açılış taslağı · fiziksel sayım onayı bekliyor."
                    : preview.length + " ürün eklenmeye hazır."}
                </p>
                <div style={{ overflowX: "auto" }}>
                  <table>
                    <thead>
                      <tr>
                        <th>Kod</th>
                        <th>Ürün</th>
                        <th>Marka ve varyant</th>
                        <th>Fiyat</th>
                        <th>Birim</th>
                        <th>Eşik</th>
                        <th>Açılış</th>
                        <th>Birim maliyet</th>
                      </tr>
                    </thead>
                    <tbody>
                      {preview.map((p) => (
                        <tr key={p.sku}>
                          <td>{p.sku}</td>
                          <td>{p.name}</td>
                          <td>
                            {[
                              p.brand,
                              p.seriesName,
                              p.modelName,
                              p.colorCode,
                              p.lengthCm ? p.lengthCm + " cm" : undefined,
                              p.packageNetQuantity
                                ? p.packageNetQuantity +
                                  " " +
                                  units[p.unit] +
                                  " / paket"
                                : undefined,
                            ]
                              .filter(Boolean)
                              .join(" · ") || "—"}
                          </td>
                          <td>
                            {p.price} {p.currency}
                          </td>
                          <td>{units[p.unit]}</td>
                          <td>{p.lowStockThreshold}</td>
                          <td>{p.openingQuantity ?? "0"}</td>
                          <td>
                            {p.unitCost === undefined
                              ? "Belirtilmedi"
                              : p.unitCost + " " + p.currency}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
                <button
                  type="button"
                  disabled={busy || !!pending}
                  onClick={() =>
                    void run(async () => {
                      const command = inventory.prepareProductImport(
                        businessId,
                        crypto.randomUUID(),
                        paste,
                      );
                      if (
                        window.confirm(
                          command.products.some(
                            (row) => Number(row.openingQuantity ?? "0") > 0,
                          )
                            ? "Fiziksel sayımı yaptınız, açılış miktarlarını ve açık ambalajları kontrol ettiniz mi? Onaylarsanız gösterilen stok ve maliyetler kaydedilecek."
                            : command.products.length +
                                " ürün gösterilen bilgilerle kaydedilsin mi?",
                        )
                      )
                        await submitImport(command);
                    })
                  }
                >
                  Toplu kaydı onayla
                </button>
              </>
            )}
          </>
        )}
      </details>
      {page && (
        <>
          {!page.items.length && (
            <div role="status">
              {appliedSku !== null ? (
                "Bu barkod veya ürün kodu bulunamadı."
              ) : lowOnly ? (
                <>
                  Kritik seviyede ürün yok.{" "}
                  {btn("Tüm ürünlere dön", () => load(false, false))}
                </>
              ) : (
                "Henüz ürün yok. İlk ürününüzü ekleyebilir veya toplu kayıt yapabilirsiniz."
              )}
            </div>
          )}
          {page.items.length > 0 && (
            <Bars
              title={
                "Stok dağılımı · " +
                page.items.length +
                " ürün" +
                (page.nextCursor ? " (yüklenenler)" : "")
              }
              rows={["Eşiğin üstünde", "Kritik", "Tükendi", "Pasif"].map(
                (label, i) => ({
                  label,
                  value: String(
                    page.items.filter(
                      (p) =>
                        inventory.stockLevel(p).status ===
                        (["available", "low", "empty", "inactive"] as const)[i],
                    ).length,
                  ),
                }),
              )}
            />
          )}
          <div className="oz-directory">
            {page.items.map((p) => {
              const level = inventory.stockLevel(p);
              return (
                <article
                  key={p.id}
                  className={level.restock ? "oz-stock-critical" : undefined}
                >
                  <h4>{p.name}</h4>
                  <p>{productVariantLabel(p)}</p>
                  <p>
                    {new Intl.NumberFormat("tr-TR", {
                      style: "currency",
                      currency: p.currency,
                      maximumFractionDigits: 4,
                    }).format(Number(p.price))}
                  </p>
                  <p>
                    Stok: {p.stockQuantity.replace(".", ",")} {units[p.unit]} ·
                    Uyarı eşiği: {p.lowStockThreshold.replace(".", ",")}{" "}
                    {units[p.unit]}
                  </p>
                  <p>
                    {stockStatusLabels[level.status]} ·{" "}
                    {p.isPublic ? "Müşteriye açık" : "İşletmeye özel"}
                  </p>
                  {level.restock && (
                    <div className="oz-stock-alert">
                      <p>
                        {level.shortage !== "0"
                          ? `Eşiğe ulaşmak için ${level.shortage.replace(".", ",")} ${units[p.unit]} eksik`
                          : "Uyarı eşiğinde veya stok tükendi"}
                      </p>
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() => onRestock(p.name, p.unit)}
                      >
                        Bu ürün için tedarikçi bul
                      </button>
                    </div>
                  )}
                  {btn("Birim maliyetini aç", async () => {
                    setCost(null);
                    const product = await inventory.readProductCost(
                      api,
                      businessId,
                      p.id,
                    );
                    setCost({
                      product,
                      amount: product.unitCost ?? "",
                      currency: product.costCurrency ?? product.currency,
                    });
                  })}
                  {cost?.product.id === p.id && (
                    <div>
                      <label>
                        Birim alış maliyeti ({units[p.unit]})
                        <input
                          inputMode="decimal"
                          value={cost.amount}
                          maxLength={17}
                          disabled={busy}
                          onChange={(e) =>
                            setCost({ ...cost, amount: e.target.value })
                          }
                        />
                      </label>
                      <label>
                        Maliyet para birimi
                        <input
                          value={cost.currency}
                          maxLength={3}
                          disabled={busy}
                          onChange={(e) =>
                            setCost({
                              ...cost,
                              currency: e.target.value.toUpperCase(),
                            })
                          }
                        />
                      </label>
                      {btn("Birim maliyetini kaydet", async () => {
                        const product = await inventory.saveProductCost(
                          api,
                          businessId,
                          cost.product,
                          cost.amount.trim().replace(",", "."),
                          cost.currency,
                        );
                        setCost({
                          product,
                          amount: product.unitCost ?? "",
                          currency: product.costCurrency ?? product.currency,
                        });
                        setSelected((selected) =>
                          selected?.id === p.id
                            ? { ...selected, revision: product.revision }
                            : selected,
                        );
                        setPage(
                          (prior) =>
                            prior && {
                              ...prior,
                              items: prior.items.map((item) =>
                                item.id === p.id
                                  ? { ...item, revision: product.revision }
                                  : item,
                              ),
                            },
                        );
                        setNotice("İleriye dönük birim maliyeti kaydedildi.");
                      })}
                    </div>
                  )}
                  <button
                    type="button"
                    aria-pressed={selected?.id === p.id}
                    disabled={busy}
                    onClick={() => {
                      setSelected(p);
                      setHistory(null);
                      setEdit(null);
                      setStockDraft(null);
                      focusStockPanel("history");
                      void run(() => movements(false, p));
                    }}
                  >
                    Hareket geçmişini aç
                  </button>
                  <button
                    type="button"
                    disabled={busy || !!pending || !!pendingImport}
                    onClick={() => {
                      setSelected(p);
                      setHistory(null);
                      setStockDraft(null);
                      setNotice("");
                      setEdit({
                        name: p.name,
                        price: p.price,
                        lowStockThreshold: p.lowStockThreshold,
                        isPublic: p.isPublic,
                        isActive: p.isActive,
                        b2bAvailable: p.b2bAvailable,
                      });
                      focusStockPanel("edit");
                    }}
                  >
                    Ürün bilgilerini düzenle
                  </button>
                  <button
                    type="button"
                    disabled={busy || !!pending || !!pendingImport}
                    onClick={() => {
                      setSelected(p);
                      setHistory(null);
                      setEdit(null);
                      setCounting(false);
                      setStockDraft({
                        direction: "IN",
                        quantity: "",
                        reason: "",
                      });
                      focusStockPanel("movement");
                    }}
                  >
                    Stok giriş / çıkış işlemi
                  </button>
                  {actorId && p.isActive && (
                    <button
                      type="button"
                      disabled={busy || !!pending || !!pendingImport}
                      onClick={() => {
                        setSelected(p);
                        setHistory(null);
                        setEdit(null);
                        setCounting(true);
                        setStockDraft({
                          direction: "IN",
                          quantity: "",
                          reason: "",
                        });
                        focusStockPanel("movement");
                      }}
                    >
                      Fiziksel sayım
                    </button>
                  )}
                </article>
              );
            })}
          </div>
          {page.nextCursor && btn("Diğer ürünleri yükle", () => load(true))}
        </>
      )}
      {selected && edit && (
        <article>
          <h4 id="business-stock-edit" tabIndex={-1}>
            {selected.name} · Ürün düzenleme
          </h4>
          <label>
            Ürün adı
            <input
              maxLength={120}
              disabled={busy}
              value={edit.name}
              onChange={(e) => setEdit({ ...edit, name: e.target.value })}
            />
          </label>
          <label>
            Fiyat ({selected.currency})
            <input
              inputMode="decimal"
              disabled={busy}
              value={edit.price}
              onChange={(e) => setEdit({ ...edit, price: e.target.value })}
            />
          </label>
          <label>
            Düşük stok eşiği ({units[selected.unit]})
            <input
              inputMode="decimal"
              disabled={busy}
              value={edit.lowStockThreshold}
              onChange={(e) =>
                setEdit({ ...edit, lowStockThreshold: e.target.value })
              }
            />
          </label>
          <label>
            <input
              type="checkbox"
              disabled={busy}
              checked={edit.isPublic}
              onChange={(e) => setEdit({ ...edit, isPublic: e.target.checked })}
            />
            Müşteri kataloğunda göster
          </label>
          <label>
            <input
              type="checkbox"
              disabled={busy}
              checked={edit.isActive}
              onChange={(e) => setEdit({ ...edit, isActive: e.target.checked })}
            />
            Aktif ürün
          </label>
          {edit.b2bAvailable !== undefined && (
            <label>
              <input
                type="checkbox"
                disabled={busy}
                checked={edit.b2bAvailable}
                onChange={(e) =>
                  setEdit({ ...edit, b2bAvailable: e.target.checked })
                }
              />
              Tedarikçi profili açıkken ürünü B2B kataloğunda göster
            </label>
          )}
          {edit.b2bAvailable !== undefined && (
            <fieldset disabled={busy}>
              <legend>B2B ürün fotoğrafı</legend>
              <ProductThumbnail
                data={edit.b2bThumbnail ?? selected.b2bThumbnail}
                name={edit.name}
              />
              <label>
                Yayın izniniz olan bir ürün fotoğrafı seçin (en fazla 8 MB)
                <input
                  type="file"
                  accept="image/jpeg,image/png,image/webp"
                  onChange={(event) => {
                    const file = event.target.files?.[0];
                    event.target.value = "";
                    if (file)
                      void run(async () => {
                        const b2bThumbnail = await prepareThumbnail(file);
                        setEdit((current) =>
                          current === edit
                            ? { ...edit, b2bThumbnail }
                            : current,
                        );
                      });
                  }}
                />
              </label>
              {!!(edit.b2bThumbnail ?? selected.b2bThumbnail) && (
                <button
                  type="button"
                  onClick={() => setEdit({ ...edit, b2bThumbnail: "" })}
                >
                  Fotoğrafı kaldır
                </button>
              )}
            </fieldset>
          )}
          <button type="button" disabled={busy} onClick={() => setEdit(null)}>
            Vazgeç
          </button>
          <button
            type="button"
            disabled={busy}
            onClick={() => {
              const product = selected,
                draft = edit;
              if (
                !window.confirm(
                  "Ürün bilgileri, fiyat ve görünürlük değişikliği kaydedilsin mi?",
                )
              )
                return;
              void run(async () => {
                setPage(null);
                setSelected(null);
                setEdit(null);
                setHistory(null);
                setNotice(
                  "Sonuç doğrulanana kadar ürün listesini yeniden yükleyin; otomatik tekrar yapılmaz.",
                );
                await inventory.editProduct(api, businessId, product, draft);
                setNotice("Ürün bilgileri kaydedildi.");
                await (appliedSku !== null ? findSku(appliedSku) : load());
              });
            }}
          >
            Değişikliği onayla ve kaydet
          </button>
        </article>
      )}
      {selected &&
        stockDraft &&
        counting &&
        actorId &&
        !pending &&
        !pendingImport && (
          <PhysicalStockCount
            key={selected.id + ":" + selected.revision}
            product={selected}
            busy={busy}
            onClose={() => setStockDraft(null)}
            onConfirm={(command) =>
              run(async () => {
                if (
                  pending ||
                  pendingImport ||
                  !actorId ||
                  command.productId !== selected.id ||
                  command.businessId !== businessId ||
                  command.expectedRevision !== selected.revision
                )
                  return;
                await submitStock(command);
              })
            }
          />
        )}
      {selected && stockDraft && !counting && !pending && !pendingImport && (
        <article>
          <h4 id="business-stock-movement" tabIndex={-1}>
            {selected.name} · Stok hareketi
          </h4>
          <p>
            Mevcut stok: {selected.stockQuantity} {units[selected.unit]}
          </p>
          <label>
            İşlem türü
            <select
              disabled={busy}
              value={stockDraft.direction}
              onChange={(e) =>
                setStockDraft({
                  ...stockDraft,
                  direction: e.target.value === "OUT" ? "OUT" : "IN",
                })
              }
            >
              <option value="IN">Giriş</option>
              <option value="OUT">Çıkış</option>
            </select>
          </label>
          <label>
            Miktar ({units[selected.unit]})
            <input
              inputMode="decimal"
              maxLength={16}
              disabled={busy}
              value={stockDraft.quantity}
              onChange={(e) =>
                setStockDraft({ ...stockDraft, quantity: e.target.value })
              }
            />
          </label>
          {stockDraft.quantity.trim() && (
            <output aria-live="polite">
              İşlem sonrası stok · Önizleme{" "}
              <strong>
                {inventory.stockPreview(
                  businessId,
                  selected,
                  stockDraft,
                  units[selected.unit],
                )}
              </strong>
            </output>
          )}
          <label>
            İşlem nedeni
            <textarea
              maxLength={200}
              disabled={busy}
              value={stockDraft.reason}
              onChange={(e) =>
                setStockDraft({ ...stockDraft, reason: e.target.value })
              }
            />
          </label>
          <button
            type="button"
            disabled={busy}
            onClick={() => setStockDraft(null)}
          >
            Vazgeç
          </button>
          <button
            type="button"
            disabled={
              busy || !stockDraft.quantity.trim() || !stockDraft.reason.trim()
            }
            onClick={() =>
              void run(async () => {
                const command = inventory.prepareStockMovement(
                  businessId,
                  selected,
                  stockDraft,
                );
                if (
                  window.confirm(
                    selected.name +
                      " · " +
                      (command.direction === "IN" ? "Giriş" : "Çıkış") +
                      " " +
                      command.quantity +
                      " " +
                      units[command.unit] +
                      " · Beklenen stok: " +
                      command.expectedAfter +
                      " · " +
                      command.reason,
                  )
                )
                  await submitStock(command);
              })
            }
          >
            Stok hareketini onayla
          </button>
        </article>
      )}
      {selected && (
        <>
          <h4 id="business-stock-history" tabIndex={-1}>
            {selected.name} · Stok hareketleri
          </h4>
          {btn("Hareket geçmişini yükle", () => movements())}
          {history && (
            <>
              {!history.items.length && <p>Hareket bulunamadı.</p>}
              {history.items.length > 0 &&
                (() => {
                  const totals = inventory.summarizeStockMovements(
                    history.items,
                  );
                  return (
                    <div className="oz-stock-totals">
                      <p>
                        {history.nextCursor
                          ? "Yüklenen hareketler"
                          : "Kayıtlı hareketler"}
                      </p>
                      <div>
                        <small>Giriş</small>
                        <strong>
                          {totals.incoming.replace(".", ",")}{" "}
                          {units[selected.unit]}
                        </strong>
                      </div>
                      <div>
                        <small>Çıkış</small>
                        <strong>
                          {totals.outgoing.replace(".", ",")}{" "}
                          {units[selected.unit]}
                        </strong>
                      </div>
                    </div>
                  );
                })()}
              {history.items.map((m) => (
                <article key={m.id} className="oz-stock-movement">
                  <div className="oz-b2b-symbol" aria-hidden="true">
                    <Glyph name="box" />
                  </div>
                  <div>
                    <h4>
                      {m.direction === "IN" ? "Stok girişi" : "Stok çıkışı"}
                    </h4>
                    {(m.serviceName || m.purchaseQuoteId) && (
                      <p>{m.serviceName ?? "B2B teslimatı"}</p>
                    )}
                    <p>
                      {m.reason} · {date(m.createdAt, timezone)}
                    </p>
                    <p>
                      İşlem sonrası: {m.quantityAfter.replace(".", ",")}{" "}
                      {units[selected.unit]}
                    </p>
                  </div>
                  <strong>
                    {m.direction === "IN" ? "+" : "−"}
                    {m.quantity.replace(".", ",")} {units[selected.unit]}
                  </strong>
                </article>
              ))}
              {history.nextCursor &&
                btn("Daha eski hareketler", () => movements(true))}
            </>
          )}
        </>
      )}
    </section>
  );
}

function MyProofs({
  api,
  actorId,
  businessId,
  timezone,
}: {
  api: MvpApiClient;
  actorId: string;
  businessId: string;
  timezone: string;
}) {
  const [page, setPage] = useState<inventory.StockProofPage | null>();
  const reader = useMemo(
    () => inventory.stockProofReader(api, businessId, actorId, setPage),
    [api, businessId, actorId],
  );
  useEffect(() => {
    const change = () => {
      if (document.hidden) reader.clear();
      else void reader.read();
    };
    change();
    document.addEventListener("visibilitychange", change);
    return () => {
      document.removeEventListener("visibilitychange", change);
      reader.clear();
    };
  }, [reader]);
  return (
    <details
      onToggle={(event) => {
        if (event.currentTarget.open) void reader.read();
      }}
    >
      <summary>Stok makbuzlarım</summary>
      <p>{inventory.stockProofNotice}</p>
      {page === null ? (
        <p role="alert">Makbuzlar alınamadı.</p>
      ) : page === undefined ? (
        <p role="status">Makbuzlar kontrol ediliyor…</p>
      ) : !page.items.length ? (
        <p>Gösterilecek makbuz bulunamadı.</p>
      ) : (
        page.items.map((item) => (
          <article key={item.id}>
            <strong>{date(item.createdAt, timezone)}</strong>
            <p style={{ whiteSpace: "pre-line", overflowWrap: "anywhere" }}>
              {item.summary}
            </p>
            <small>Makbuz · {item.id}</small>
          </article>
        ))
      )}
      <button
        type="button"
        disabled={page === undefined}
        onClick={() => void reader.read()}
      >
        En son makbuzları getir
      </button>
      {page?.nextCursor && (
        <button
          type="button"
          onClick={() => void reader.read(page.nextCursor ?? undefined)}
        >
          Daha eski makbuzlar
        </button>
      )}
    </details>
  );
}
