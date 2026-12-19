import { captureLocalProductBarcode } from "./local-product-barcode";
import { deviceBarcodeDecoder } from "./device-barcode";
import { ProductQuickCreate } from "./ProductQuickCreate";
import {
  openingConfirmed,
  requiresOpeningConfirmation,
  type OpeningConfirmation,
} from "./opening-confirmation";
import { recountSupply, supplyReview } from "./supply-count";
import { inventoryAccess } from "./inventory-access";
import {
  confirmedPhysicalCount,
  physicalCountScope,
  previewPhysicalCount,
  type PhysicalCountReview,
} from "./physical-count-review";
import { ProductPictureEditor } from "./ProductPicture";
import { Comparisons, useOpeningRead } from "./Comparisons";
import { randomUUID } from "expo-crypto";
import { useEffect, useMemo, useRef, useState } from "react";
import {
  AppState,
  Image,
  Pressable,
  StyleSheet,
  TextInput,
  View,
} from "react-native";
import type {
  MvpApiClient,
  InventoryUnit,
  ProductImportRow,
  ProductPage,
  StockMovement,
} from "@beauty-platform/types";
import {
  AppText as Text,
  formatPrice,
  createThemedStyles,
  useOrzellPalette,
} from "./ui";
import { StudioIcon } from "./StudioIcon";
import { parseProductRows } from "./product-import";
import {
  ApiError,
  formatMinorUnits,
  b2bPicture,
  businessInventory,
  productVariantLabel,
} from "@beauty-platform/types";
export const unitLabel = { UNIT: "adet", ML: "ml", G: "g" };
const stockStatusLabels = {
  available: "Stok mevcut",
  low: "Kritik stok",
  empty: "Stok tükendi",
  inactive: "Pasif",
};

function StockIcon({ value }: { value?: string | null }) {
  const styles = useStyles();
  const uri = b2bPicture(value);
  const [failed, setFailed] = useState<string>();
  if (uri && failed !== uri)
    return (
      <Image
        source={{ uri }}
        accessible={false}
        resizeMode="contain"
        onError={() => setFailed(uri)}
        style={{ width: 64, height: 64, borderRadius: 14, marginRight: 7 }}
      />
    );
  return (
    <View style={styles.productIcon}>
      <StudioIcon name="inventory" size={23} />
    </View>
  );
}
function StockGauge({ item }: { item: businessInventory.ScopedProduct }) {
  const p = useOrzellPalette();
  const threshold = Number(item.lowStockThreshold);
  if (!item.isActive || !(threshold > 0)) return null;
  const fill = Math.min(100, (100 * Number(item.stockQuantity)) / threshold);
  return (
    <View style={{ marginVertical: 7 }}>
      <View
        style={{
          height: 6,
          borderRadius: 4,
          backgroundColor: p.border,
          overflow: "hidden",
        }}
      >
        <View
          style={{
            height: 6,
            backgroundColor: p.lavender,
            width: (fill + "%") as `${number}%`,
          }}
        />
      </View>
      <Text style={{ fontSize: 12, color: p.muted, marginTop: 4 }}>
        {fill >= 100
          ? Number(item.stockQuantity) > threshold
            ? "Uyarı eşiğinin üzerinde"
            : "Uyarı eşiğinde"
          : "Uyarı eşiğine göre stok · %" + Math.floor(fill)}
      </Text>
    </View>
  );
}
export function ProductInventory({
  accessScope,
  api,
  businessId,
  timezone,
  authScopeKey,
  onRestock,
  pendingStore,
  pendingImportStore,
  busy: parentBusy,
  run,
}: {
  accessScope: Parameters<typeof inventoryAccess>[0];
  api: MvpApiClient;
  businessId: string;
  timezone?: string;
  authScopeKey: string;
  onRestock: (query: string, unit: InventoryUnit) => void;
  pendingStore: Map<string, businessInventory.ConfirmedStockMovement>;
  pendingImportStore: Map<string, businessInventory.ConfirmedProductImport>;
  busy: boolean;
  run: (action: () => Promise<void>) => Promise<void>;
}) {
  const styles = useStyles();
  const palette = useOrzellPalette();
  const access = inventoryAccess(accessScope);
  const [recent, setRecent] = useState<
    businessInventory.RecentStockMovement[] | null
  >(null);
  const [recentFailed, setRecentFailed] = useState(false);
  const [moreRecent, setMoreRecent] = useState(false);
  const first = useOpeningRead(async () => {
    await Promise.all([load(), loadRecent()]);
  });
  const busy = parentBusy || first === "loading";
  const [products, setProducts] = useState<businessInventory.ScopedProduct[]>(
    [],
  );
  const [cursor, setCursor] = useState<string | null>(null);
  const [lowOnly, setLowOnly] = useState(false);
  const [skuSearch, setSkuSearch] = useState("");
  const [appliedSku, setAppliedSku] = useState<string | null>(null);
  const lookupEpoch = useRef(0);
  useEffect(
    () => () => {
      lookupEpoch.current++;
    },
    [businessId, authScopeKey, api],
  );

  const [cost, setCost] = useState<{
    product: businessInventory.ProductCost;
    amount: string;
    currency: string;
  } | null>(null);
  const [loaded, setLoaded] = useState(false);
  const [supplies, setSupplies] = useState(false);
  const [importOpen, setImportOpen] = useState(false);
  const [supplyValue, setSupplyValue] =
    useState<ReturnType<typeof supplyReview>>();
  const [countEdit, editCount] = useState<{
    sku: string;
    count: string;
    loose: string;
    error?: string;
  }>();
  const [paste, setPaste] = useState("");
  const [preview, setPreview] = useState<ProductImportRow[]>([]);
  const [openingConfirmation, setOpeningConfirmation] =
    useState<OpeningConfirmation>();
  const [selected, setSelected] =
    useState<businessInventory.ScopedProduct | null>(null);
  const [tab, setTab] = useState<"movement" | "count" | "history" | "details">(
    "movement",
  );
  const [quantity, setQuantity] = useState("");
  const [packageMode, setPackageMode] = useState(false);
  const [wholePackages, setWholePackages] = useState("");
  const [looseQuantity, setLooseQuantity] = useState("");
  const converted = (() => {
    if (!packageMode || !selected) return null;
    try {
      return businessInventory.packageQuantity(
        selected,
        wholePackages,
        looseQuantity,
      );
    } catch {
      return null;
    }
  })();
  const movementQuantity = packageMode ? (converted?.quantity ?? "") : quantity;
  const [reason, setReason] = useState("");
  const [direction, setDirection] = useState<"IN" | "OUT">("IN");
  const [history, setHistory] = useState<ProductPage<StockMovement> | null>(
    null,
  );
  const scope = JSON.stringify([authScopeKey, businessId]);
  const openingNeedsConfirmation = requiresOpeningConfirmation(
    preview,
    supplies,
  );
  const countConfirmed = openingConfirmed(openingConfirmation, scope, paste);
  const [movementNotice, setMovementNotice] = useState("");
  const [pendingMovement, setPendingMovement] =
    useState<businessInventory.ConfirmedStockMovement | null>(
      () => pendingStore.get(scope) ?? null,
    );
  const [pendingImport, setPendingImport] =
    useState<businessInventory.ConfirmedProductImport | null>(
      () => pendingImportStore.get(scope) ?? null,
    );
  const [message, setMessage] = useState("");
  const [editName, setEditName] = useState("");
  const [editBrand, setEditBrand] = useState("");
  const [editColorCode, setEditColorCode] = useState("");
  const [editPackageNet, setEditPackageNet] = useState("");
  const [editPrice, setEditPrice] = useState("");
  const [editThreshold, setEditThreshold] = useState("");
  const base = `/businesses/${businessId}/products`;
  const button = (label: string, action: () => Promise<void>) => (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      disabled={busy}
      onPress={() => void run(action)}
      style={[styles.button, busy && styles.disabled]}
    >
      <Text style={styles.buttonText}>{label}</Text>
    </Pressable>
  );
  const field = (
    label: string,
    value: string,
    change: (value: string) => void,
  ) => (
    <TextInput
      accessibilityLabel={label}
      placeholder={label}
      placeholderTextColor={palette.muted}
      style={styles.input}
      editable={!busy}
      value={value}
      onChangeText={change}
      maxLength={200}
    />
  );
  function chooseProduct(
    product: businessInventory.ScopedProduct,
    nextTab: typeof tab,
  ) {
    setSelected(product);
    setTab(nextTab);
    setDirection("IN");
    setCost(null);
    if (!pendingMovement) setMovementNotice("");
    setEditName(product.name);
    setEditBrand(product.brand ?? "");
    setEditColorCode(product.colorCode ?? "");
    setEditPackageNet(product.packageNetQuantity ?? "");
    setEditPrice(product.price);
    setEditThreshold(product.lowStockThreshold);
    setQuantity("");
    setPackageMode(false);
    setWholePackages("");
    setLooseQuantity("");
    setReason("");
    setHistory(null);
    setMessage("");
  }
  function confirmCount(review: PhysicalCountReview) {
    if (!selected) return;
    const command = confirmedPhysicalCount(
      review,
      scope,
      selected,
      access.manage &&
        !busy &&
        selected.businessId === businessId &&
        !pendingStore.has(scope) &&
        !pendingImportStore.has(scope) &&
        AppState.currentState === "active",
    );
    if (!command) return;
    void run(() => submitMovement(command));
  }
  async function loadRecent() {
    setRecent(null);
    setRecentFailed(false);
    try {
      setRecent(await businessInventory.readRecentMovements(api, businessId));
    } catch {
      setRecentFailed(true);
    }
  }
  async function findSku(input: string) {
    const sku = input.trim();
    const version = ++lookupEpoch.current;
    setCost(null);
    setSelected(null);
    setHistory(null);
    setProducts([]);
    setCursor(null);
    setLoaded(false);
    setAppliedSku(sku);
    setLowOnly(false);
    const product = await businessInventory.readProductBySku(
      api,
      businessId,
      sku,
    );
    if (version !== lookupEpoch.current) return;
    setProducts(product ? [product] : []);
    setLoaded(true);
  }
  async function scanSku() {
    if (!deviceBarcodeDecoder) return;
    const version = ++lookupEpoch.current;
    const code = await captureLocalProductBarcode(
      deviceBarcodeDecoder,
      () => version === lookupEpoch.current,
    );
    if (code && version === lookupEpoch.current) {
      setSkuSearch(code);
      await findSku(code);
    }
  }
  async function load(more = false, lowStock = lowOnly) {
    if (!more) setAppliedSku(null);

    if (more && !cursor) return;
    setCost(null);
    const page = await businessInventory.readProducts(
      api,
      businessId,
      more ? (cursor ?? undefined) : undefined,
      lowStock,
    );
    setLowOnly(lowStock);
    const known = new Set(products.map((p) => p.id));
    const values = more
      ? [...products, ...page.items.filter((p) => !known.has(p.id))]
      : page.items;
    setProducts(values);
    setCursor(page.nextCursor);
    setLoaded(true);
    if (selected) {
      const current = values.find((p) => p.id === selected.id) ?? null;
      setSelected(current);
      if (current) {
        setEditName(current.name);
        setEditBrand(current.brand ?? "");
        setEditColorCode(current.colorCode ?? "");
        setEditPackageNet(current.packageNetQuantity ?? "");
        setEditPrice(current.price);
        setEditThreshold(current.lowStockThreshold);
      }
      setHistory(null);
    }
  }
  async function refreshProduct(productId: string) {
    const before = products.find((product) => product.id === productId);
    if (!before) {
      if (appliedSku !== null) await findSku(appliedSku);
      else await load(false, lowOnly);
      return;
    }
    const result = await businessInventory.readProductBySku(
      api,
      businessId,
      before.sku,
    );
    if (result && result.id !== productId)
      throw new Error("Ürün kartı değişti; listeyi yenileyin.");
    const current = result;
    setProducts((items) =>
      current
        ? items.map((product) => (product.id === productId ? current : product))
        : items.filter((product) => product.id !== productId),
    );
    setSelected(current ?? null);
    setHistory(null);
    if (current) {
      setEditName(current.name);
      setEditBrand(current.brand ?? "");
      setEditColorCode(current.colorCode ?? "");
      setEditPackageNet(current.packageNetQuantity ?? "");
      setEditPrice(current.price);
      setEditThreshold(current.lowStockThreshold);
    }
  }
  async function loadMovements(more = false) {
    if (!selected || (more && !history?.nextCursor)) return;
    const prior = more ? history : null;
    const next = await businessInventory.readMovements(
      api,
      businessId,
      selected.id,
      prior?.nextCursor ?? undefined,
    );
    const known = new Set(prior?.items.map((move) => move.id));
    setHistory({
      items: [
        ...(prior?.items ?? []),
        ...next.items.filter((move) => !known.has(move.id)),
      ],
      nextCursor: next.nextCursor,
    });
  }
  const [retryKey, setRetryKey] = useState<string>();
  async function submitMovement(
    command: businessInventory.ConfirmedStockMovement,
    lookup = false,
  ) {
    setRetryKey(undefined);
    setRecent(null);
    pendingStore.set(scope, command);
    setPendingMovement(command);
    setMovementNotice(
      "Stok hareketinin sonucu doğrulanmadı. Aynı hareketi tekrar doğrulamak için bekleyen işlemi kullanın.",
    );
    try {
      const receipt = await (
        lookup
          ? businessInventory.readStockMovementReceipt
          : businessInventory.postStockMovement
      )(api, businessId, command);
      pendingStore.delete(scope);
      setPendingMovement(null);
      setQuantity("");
      setPackageMode(false);
      setWholePackages("");
      setLooseQuantity("");
      setReason("");
      setMovementNotice(
        "Stok hareketi kaydedildi. İşlem sonrası stok: " +
          receipt.quantityAfter,
      );
    } catch (error) {
      if (lookup) {
        if (!(error instanceof ApiError && error.status === 404)) throw error;
        setRetryKey(command.idempotencyKey);
        setMovementNotice(
          "Makbuz bulunamadı. Yeni kayıt gönderilmedi. Stokları kontrol ettikten sonra aynı işlemi yeniden gönderebilirsiniz.",
        );
        return;
      }
      if (!(error instanceof ApiError && error.status === 409)) throw error;
      pendingStore.delete(scope);
      setPendingMovement(null);
      setMovementNotice(
        "Stok hareketi kaydedilmedi. Miktarı ve yenilenen stoğu kontrol edin.",
      );
    }
    try {
      await refreshProduct(command.productId);
    } catch {
      setSelected(null);
      setMovementNotice(
        (notice) => notice + " Güncel miktar için ürün listesini yenileyin.",
      );
    }
  }
  async function submitImport(
    command: businessInventory.ConfirmedProductImport,
    lookup = false,
  ) {
    setRetryKey(undefined);
    setRecent(null);
    if (!access.canImport(command.products)) {
      setMessage("Bu açılış için stok ve maliyet yetkilerini kontrol et.");
      return;
    }
    pendingImportStore.set(scope, command);
    setPendingImport(command);
    setMessage("Toplu kayıt sonucu henüz doğrulanmadı.");
    let count: number;
    try {
      const items = await (
        lookup
          ? businessInventory.readProductImportReceipt
          : businessInventory.postProductImport
      )(api, businessId, command);
      count = items.length;
    } catch (error) {
      if (lookup) {
        if (!(error instanceof ApiError && error.status === 404)) throw error;
        setRetryKey(command.idempotencyKey);
        setMessage(
          "Makbuz bulunamadı. Yeni kayıt gönderilmedi. Stokları kontrol ettikten sonra aynı işlemi yeniden gönderebilirsiniz.",
        );
        return;
      }
      if (!(error instanceof ApiError && error.status === 409)) throw error;
      pendingImportStore.delete(scope);
      setPendingImport(null);
      setMessage(
        "Toplu kayıt tamamlanmadı. Ürün kodlarını ve mevcut ürünleri kontrol edin.",
      );
      return;
    }
    pendingImportStore.delete(scope);
    setPendingImport(null);
    setPaste("");
    setPreview([]);
    setSupplyValue(undefined);
    setOpeningConfirmation(undefined);
    setMessage(count + " ürün kaydedildi.");
    try {
      await load();
    } catch {
      setMessage(
        count +
          " ürün kaydedildi. Güncel kayıtlar için ürün listesini yenileyin.",
      );
    }
  }
  return (
    <View style={styles.panel}>
      <View style={styles.listHeader}>
        <Text accessibilityRole="header" style={styles.title}>
          Stok takibi
        </Text>
        {loaded && !selected && (
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Stokları yenile"
            accessibilityState={{ disabled: busy }}
            disabled={busy}
            onPress={() =>
              void run(async () => {
                await Promise.all([
                  appliedSku !== null
                    ? findSku(appliedSku)
                    : load(false, lowOnly),
                  loadRecent(),
                ]);
              })
            }
            style={styles.listRefresh}
          >
            <StudioIcon name="inventory" size={17} />
            <Text style={styles.restockText}>Yenile</Text>
          </Pressable>
        )}
      </View>
      {access.manage && loaded && !selected && !pendingImport && (
        <ProductQuickCreate
          key={scope}
          busy={busy}
          canWriteCost={access.writeCost}
          onConfirm={(draft) =>
            void run(async () => {
              if (pendingImportStore.has(scope)) {
                setMessage("Bekleyen ürün kaydını önce doğrula.");
                return;
              }
              const command = businessInventory.prepareProductImport(
                businessId,
                randomUUID(),
                draft.paste,
              );
              await submitImport({ ...command, products: [draft.row] });
            })
          }
        />
      )}
      {access.manage && !selected && (
        <MyProofs
          key={scope}
          api={api}
          actorId={authScopeKey}
          businessId={businessId}
          zone={timezone ?? "UTC"}
        />
      )}
      {!!message && (
        <Text accessibilityRole="alert" style={styles.body}>
          {message}
        </Text>
      )}
      {!!movementNotice && (
        <Text
          accessibilityRole="alert"
          accessibilityLiveRegion="polite"
          style={styles.body}
        >
          {movementNotice}
        </Text>
      )}
      {access.manage && pendingMovement && (
        <>
          <Text>
            {pendingMovement.direction === "IN" ? "Giriş" : "Çıkış"} ·{" "}
            {pendingMovement.quantity} {pendingMovement.unit} ·{" "}
            {pendingMovement.reason}
          </Text>
          {button("Bekleyen stok hareketini doğrula", () =>
            submitMovement(pendingMovement, true),
          )}
          {retryKey === pendingMovement.idempotencyKey &&
            button("Aynı stok hareketini yeniden gönder", () =>
              submitMovement(pendingMovement),
            )}
        </>
      )}
      {pendingImport && (
        <>
          <Text style={styles.body}>
            Bekleyen toplu kayıt: {pendingImport.products.length} ürün
          </Text>
          {access.canImport(pendingImport.products) ? (
            <>
              {button("Bekleyen toplu kaydı doğrula", () =>
                submitImport(pendingImport, true),
              )}
              {retryKey === pendingImport.idempotencyKey &&
                button("Aynı toplu kaydı yeniden gönder", () =>
                  submitImport(pendingImport),
                )}
            </>
          ) : (
            <Text>Kaydı doğrulamak için işlem yetkisi gerekiyor.</Text>
          )}
        </>
      )}
      {first === "loading" && <Text>Stoklar hazırlanıyor…</Text>}
      {!loaded && first === "failed" && (
        <Text accessibilityRole="alert">Stoklar alınamadı.</Text>
      )}
      {!selected && (
        <>
          {field("Barkod veya ürün kodu", skuSearch, setSkuSearch)}
          {button("Ürünü bul", () => findSku(skuSearch))}
          {deviceBarcodeDecoder && button("Kamerayla barkod bul", scanSku)}
          {appliedSku !== null &&
            button("Tüm ürünlere dön", async () => {
              setSkuSearch("");
              await load(false, false);
            })}
          {!loaded && button("Stokları getir", () => load(false, false))}
          {loaded && (
            <View style={styles.listFilters}>
              {([false, true] as const).map((filter) => (
                <Pressable
                  key={String(filter)}
                  accessibilityRole="button"
                  accessibilityLabel={
                    filter ? "Eksilen stokları göster" : "Tüm ürünler"
                  }
                  accessibilityState={{
                    selected: lowOnly === filter,
                    disabled: busy || lowOnly === filter,
                  }}
                  disabled={busy || lowOnly === filter}
                  onPress={() => void run(async () => load(false, filter))}
                  style={[
                    styles.listFilter,
                    lowOnly === filter && styles.selected,
                  ]}
                >
                  <Text style={styles.tabText}>
                    {filter ? "Kritik stok" : "Tüm ürünler"}
                  </Text>
                </Pressable>
              ))}
            </View>
          )}
          {loaded && (
            <View style={styles.card}>
              <View style={styles.listHeader}>
                <Text accessibilityRole="header" style={styles.heading}>
                  Son stok hareketleri
                </Text>
                <Pressable
                  accessibilityRole="button"
                  disabled={busy}
                  accessibilityLabel="Son stok hareketlerini yenile"
                  onPress={() => void run(loadRecent)}
                  style={styles.listRefresh}
                >
                  <Text style={styles.restockText}>
                    {recent ? "Yenile" : "Getir"}
                  </Text>
                </Pressable>
              </View>
              {recentFailed && (
                <Text accessibilityRole="alert" style={styles.body}>
                  Son hareketler alınamadı.
                </Text>
              )}
              {recent && !recent.length && (
                <Text style={styles.body}>Henüz kayıtlı hareket yok.</Text>
              )}
              {recent?.slice(0, moreRecent ? 10 : 3).map((entry) => (
                <View key={entry.id} style={styles.historyRow}>
                  <View style={styles.productIcon}>
                    <StudioIcon name="inventory" size={20} />
                  </View>
                  <View style={styles.productIdentity}>
                    <Text style={styles.heading}>
                      {entry.product.name}
                      {entry.product.colorCode
                        ? " · " + entry.product.colorCode
                        : ""}
                    </Text>
                    <Text style={styles.body}>
                      {entry.product.sku} ·{" "}
                      {entry.labelSource === "CATALOG"
                        ? "Güncel kart"
                        : "İşlem kaydı"}{" "}
                      ·{" "}
                      {new Date(entry.createdAt).toLocaleString("tr-TR", {
                        timeZone: timezone,
                      })}
                    </Text>
                    <Text style={styles.body}>
                      İşlem bakiyesi: {entry.quantityBefore} →{" "}
                      {entry.quantityAfter} {unitLabel[entry.product.unit]}
                    </Text>
                  </View>
                  <Text style={styles.price}>
                    {entry.direction === "IN" ? "+" : "−"}
                    {entry.quantity} {unitLabel[entry.product.unit]}
                  </Text>
                </View>
              ))}
              {!!recent && recent.length > 3 && (
                <Pressable
                  accessibilityRole="button"
                  onPress={() => setMoreRecent(!moreRecent)}
                >
                  <Text style={styles.restockText}>
                    {moreRecent
                      ? "Daha az göster"
                      : "Son " + recent.length + " hareket"}
                  </Text>
                </Pressable>
              )}
            </View>
          )}
          {loaded && (
            <>
              {!products.length && (
                <Text style={styles.body}>
                  {appliedSku !== null
                    ? "Bu barkod veya ürün kodu bulunamadı."
                    : lowOnly
                      ? "Kritik stok seviyesinde ürün yok."
                      : "Henüz ürün eklenmedi."}
                </Text>
              )}
              {products.map((product) => {
                const level = businessInventory.stockLevel(product);
                return (
                  <View
                    key={product.id}
                    style={[
                      styles.listCard,
                      level.restock && styles.listCritical,
                    ]}
                  >
                    <Pressable
                      accessibilityRole="button"
                      accessibilityLabel={
                        product.name +
                        (access.manage
                          ? " ürününü yönet"
                          : " stok geçmişini gör")
                      }
                      accessibilityState={{ disabled: busy }}
                      accessibilityHint={`${stockStatusLabels[level.status]}. Mevcut stok ${product.stockQuantity.replace(".", ",")} ${unitLabel[product.unit]}`}
                      disabled={busy}
                      style={styles.listMain}
                      onPress={() =>
                        chooseProduct(
                          product,
                          access.manage ? "movement" : "history",
                        )
                      }
                    >
                      <View style={styles.productHeader}>
                        <StockIcon value={product.b2bThumbnail} />
                        <View style={styles.productIdentity}>
                          <Text style={styles.heading}>{product.name}</Text>
                          <Text style={styles.body}>{product.sku}</Text>
                          <Text style={styles.body}>
                            {productVariantLabel(product)}
                          </Text>
                          <Text style={styles.price}>
                            {formatPrice(product.price, product.currency)}
                          </Text>
                        </View>
                        <Text style={styles.price}>›</Text>
                      </View>
                      <View style={styles.listMetrics}>
                        <View style={styles.listMetric}>
                          <Text style={styles.listMeta}>Mevcut stok</Text>
                          <Text style={styles.listValue}>
                            {product.stockQuantity.replace(".", ",")}{" "}
                            {unitLabel[product.unit]}
                          </Text>
                        </View>
                        <View style={styles.listMetric}>
                          <Text style={styles.listMeta}>Uyarı eşiği</Text>
                          <Text style={styles.listValue}>
                            {product.lowStockThreshold.replace(".", ",")}{" "}
                            {unitLabel[product.unit]}
                          </Text>
                        </View>
                      </View>
                      <StockGauge item={product} />
                      <Text style={styles.listMeta}>
                        {stockStatusLabels[level.status]} ·{" "}
                        {product.isPublic ? "Müşteriye açık" : "İşletmeye özel"}
                      </Text>
                    </Pressable>
                    {access.manage && product.isActive && (
                      <Pressable
                        accessibilityRole="button"
                        accessibilityLabel={product.name + " fiziksel sayım"}
                        disabled={busy || !!pendingMovement || !!pendingImport}
                        style={[
                          styles.tab,
                          (busy || !!pendingMovement || !!pendingImport) &&
                            styles.disabled,
                        ]}
                        onPress={() => chooseProduct(product, "count")}
                      >
                        <Text style={styles.tabText}>Fiziksel sayım</Text>
                      </Pressable>
                    )}
                    {level.restock && (
                      <View style={styles.listRestock}>
                        <Text style={[styles.restockText, { flex: 1 }]}>
                          {level.shortage !== "0"
                            ? `Eşiğe ${level.shortage.replace(".", ",")} ${unitLabel[product.unit]} eksik`
                            : "Uyarı eşiğinde veya stok tükendi"}
                        </Text>
                        <Pressable
                          accessibilityRole="button"
                          accessibilityLabel={`${product.name} için tedarikçi bul`}
                          accessibilityState={{ disabled: busy }}
                          disabled={busy}
                          onPress={() =>
                            void run(async () =>
                              onRestock(product.name, product.unit),
                            )
                          }
                          style={styles.listRestockAction}
                        >
                          <Text style={styles.restockText}>
                            Tedarikçi bul ›
                          </Text>
                        </Pressable>
                      </View>
                    )}
                  </View>
                );
              })}
              {!!cursor && button("Diğer ürünleri yükle", () => load(true))}
              {!!products.length && (
                <Comparisons
                  title={"Stok dağılımı" + (cursor ? " · yüklenenler" : "")}
                  rows={["Eşiğin üstünde", "Kritik", "Tükendi", "Pasif"].map(
                    (name, i) => ({
                      name,
                      value: String(
                        products.filter(
                          (p) =>
                            businessInventory.stockLevel(p).status ===
                            (
                              ["available", "low", "empty", "inactive"] as const
                            )[i],
                        ).length,
                      ),
                    }),
                  )}
                />
              )}
            </>
          )}
        </>
      )}
      {selected && (
        <>
          {button("Ürün listesine dön", async () => {
            setSelected(null);
            setCost(null);
            setHistory(null);
          })}
          <View style={styles.card}>
            <View style={styles.productHeader}>
              <StockIcon value={selected.b2bThumbnail} />
              <View style={styles.productIdentity}>
                <Text accessibilityRole="header" style={styles.heading}>
                  {selected.name}
                </Text>
                <Text style={styles.body}>{selected.sku}</Text>
                <Text style={styles.body}>{productVariantLabel(selected)}</Text>
              </View>
            </View>
            <View style={styles.metrics}>
              <View style={styles.metric}>
                <Text style={styles.body}>Mevcut stok</Text>
                <Text style={styles.heading}>
                  {selected.stockQuantity.replace(".", ",")}{" "}
                  {unitLabel[selected.unit]}
                </Text>
              </View>
              <View style={styles.metric}>
                <Text style={styles.body}>Uyarı eşiği</Text>
                <Text style={styles.heading}>
                  {selected.lowStockThreshold.replace(".", ",")}{" "}
                  {unitLabel[selected.unit]}
                </Text>
              </View>
            </View>
          </View>
          <StockGauge item={selected} />
          {!!selected.packageNetQuantity && (
            <Text style={styles.body}>
              Ambalaj neti: {selected.packageNetQuantity}{" "}
              {unitLabel[selected.unit]}. Stok gerçek toplam{" "}
              {unitLabel[selected.unit]} olarak tutulur.
            </Text>
          )}
          {businessInventory.stockLevel(selected).restock && (
            <View style={styles.card}>
              <Text style={styles.heading}>
                {
                  stockStatusLabels[
                    businessInventory.stockLevel(selected).status
                  ]
                }
              </Text>
              {button("Bu ürün için tedarikçi bul", async () =>
                onRestock(selected.name, selected.unit),
              )}
            </View>
          )}
          <View style={styles.row}>
            {(
              [
                ["movement", "Hareket"],
                ["count", "Sayım"],
                ["history", "Geçmiş"],
                ["details", "Ürün bilgileri"],
              ] as const
            )
              .filter(
                ([key]) =>
                  (access.manage && (key !== "count" || selected.isActive)) ||
                  key === "history" ||
                  (key === "details" && access.readCost),
              )
              .map(([key, label]) => (
                <Pressable
                  key={key}
                  accessibilityRole="button"
                  accessibilityState={{ selected: tab === key, disabled: busy }}
                  disabled={busy}
                  style={[styles.tab, tab === key && styles.selected]}
                  onPress={() =>
                    void run(async () => {
                      setTab(key);
                      if (key === "history" && !history) await loadMovements();
                    })
                  }
                >
                  <Text style={styles.tabText}>{label}</Text>
                </Pressable>
              ))}
          </View>
          {access.manage && selected.isActive && tab === "count" && (
            <PhysicalCount
              key={physicalCountScope(scope, selected)}
              scope={scope}
              businessId={businessId}
              product={selected}
              busy={busy || !!pendingMovement || !!pendingImport}
              blocked={!!pendingMovement || !!pendingImport}
              onConfirm={confirmCount}
            />
          )}
          {access.manage && tab === "movement" && (
            <View style={styles.card}>
              <View style={styles.row}>
                {button(
                  direction === "IN" ? "Giriş seçili" : "Stok girişi",
                  async () => setDirection("IN"),
                )}
                {button(
                  direction === "OUT" ? "Çıkış seçili" : "Stok çıkışı",
                  async () => setDirection("OUT"),
                )}
              </View>
              {!!selected.packageNetQuantity &&
                !pendingMovement &&
                button(
                  packageMode
                    ? "Doğrudan miktar gir"
                    : "Ambalaj sayısından hesapla",
                  async () => {
                    setPackageMode(!packageMode);
                    setQuantity("");
                    setWholePackages("");
                    setLooseQuantity("");
                  },
                )}
              {packageMode ? (
                <>
                  <Text style={styles.body}>
                    Bir ambalaj: {selected.packageNetQuantity}{" "}
                    {unitLabel[selected.unit]}
                  </Text>
                  {field("Tam ambalaj sayısı", wholePackages, setWholePackages)}
                  {field(
                    `Açık ambalajlarda ölçülen toplam (${unitLabel[selected.unit]})`,
                    looseQuantity,
                    setLooseQuantity,
                  )}
                  <Text style={styles.body}>
                    {converted
                      ? `Gerçek toplam: ${converted.quantity} ${unitLabel[selected.unit]}`
                      : "Tam ambalaj sayısını ve varsa ölçülen açık miktarı gir."}
                  </Text>
                </>
              ) : (
                field(
                  `Miktar (${unitLabel[selected.unit]})`,
                  quantity,
                  setQuantity,
                )
              )}
              {!pendingMovement && !!movementQuantity.trim() && (
                <View style={styles.card}>
                  <Text style={styles.body}>İşlem sonrası stok · Önizleme</Text>
                  <Text accessibilityLiveRegion="polite" style={styles.heading}>
                    {businessInventory.stockPreview(
                      businessId,
                      selected,
                      { direction, quantity: movementQuantity },
                      unitLabel[selected.unit],
                    )}
                  </Text>
                </View>
              )}
              {field("Stok hareketi açıklaması", reason, setReason)}
              {!pendingMovement &&
                button("Stok hareketini kaydet", async () => {
                  let command: businessInventory.ConfirmedStockMovement;
                  try {
                    command = businessInventory.prepareStockMovement(
                      businessId,
                      selected,
                      {
                        direction,
                        quantity: movementQuantity,
                        reason,
                        ...(converted
                          ? { packaging: converted.packaging }
                          : {}),
                      },
                    );
                  } catch {
                    setMovementNotice(
                      "Miktarı, açıklamayı ve işlemin ardından kalacak stok miktarını kontrol edin.",
                    );
                    return;
                  }
                  await submitMovement(command);
                })}
            </View>
          )}
          {tab === "history" && (
            <View style={styles.card}>
              {button("Stok geçmişini yükle", () => loadMovements())}
              {history && !history.items.length && (
                <Text style={styles.body}>Henüz stok hareketi yok.</Text>
              )}
              {history &&
                history.items.length > 0 &&
                (() => {
                  const totals = businessInventory.summarizeStockMovements(
                    history.items,
                  );
                  return (
                    <View style={styles.metrics}>
                      <Text style={styles.historyLabel}>
                        {history.nextCursor
                          ? "Yüklenen hareketler"
                          : "Kayıtlı hareketler"}
                      </Text>
                      <View style={styles.metric}>
                        <Text style={styles.body}>Giriş</Text>
                        <Text style={styles.heading}>
                          {totals.incoming.replace(".", ",")}{" "}
                          {unitLabel[selected.unit]}
                        </Text>
                      </View>
                      <View style={styles.metric}>
                        <Text style={styles.body}>Çıkış</Text>
                        <Text style={styles.heading}>
                          {totals.outgoing.replace(".", ",")}{" "}
                          {unitLabel[selected.unit]}
                        </Text>
                      </View>
                      <View style={styles.metric}>
                        <Text style={styles.body}>Kalan · son okunan</Text>
                        <Text style={styles.price}>
                          {selected.stockQuantity.replace(".", ",")}{" "}
                          {unitLabel[selected.unit]}
                        </Text>
                      </View>
                    </View>
                  );
                })()}
              {history?.items.map((item) => (
                <View key={item.id} style={styles.historyRow}>
                  <View style={styles.productIcon}>
                    <StudioIcon name="inventory" size={20} />
                  </View>
                  <View style={styles.productIdentity}>
                    <Text style={styles.heading}>
                      {item.direction === "IN" ? "Stok girişi" : "Stok çıkışı"}
                    </Text>
                    {(item.serviceName || item.purchaseQuoteId) && (
                      <Text style={styles.body}>
                        {item.serviceName ?? "B2B teslimatı"}
                      </Text>
                    )}
                    <Text style={styles.body}>{item.reason}</Text>
                    <Text style={styles.body}>
                      {new Date(item.createdAt).toLocaleString("tr-TR", {
                        timeZone: timezone,
                      })}
                    </Text>
                    {!!item.actorId && (
                      <Text style={styles.body}>
                        İşlem hesabı: {item.actorId}
                      </Text>
                    )}
                    {!!item.packaging && (
                      <Text style={styles.body}>
                        {item.packaging.wholePackages} ambalaj ×{" "}
                        {item.packaging.netQuantity} + ölçülen{" "}
                        {item.packaging.looseQuantity}{" "}
                        {unitLabel[selected.unit]}
                      </Text>
                    )}
                    {!!item.quantityBefore && (
                      <Text style={styles.body}>
                        İşlem öncesi: {item.quantityBefore}{" "}
                        {unitLabel[selected.unit]}
                      </Text>
                    )}
                    <Text style={styles.body}>
                      İşlem sonrası: {item.quantityAfter.replace(".", ",")}{" "}
                      {unitLabel[selected.unit]}
                    </Text>
                  </View>
                  <Text style={styles.price}>
                    {item.direction === "IN" ? "+" : "−"}
                    {item.quantity.replace(".", ",")} {unitLabel[selected.unit]}
                  </Text>
                </View>
              ))}
              {!!history?.nextCursor &&
                button("Daha eski hareketleri göster", () =>
                  loadMovements(true),
                )}
            </View>
          )}
          {tab === "details" && (
            <View style={styles.card}>
              {access.readCost &&
                button("Birim maliyetini aç", async () => {
                  setCost(null);
                  const product = await businessInventory.readProductCost(
                    api,
                    businessId,
                    selected.id,
                  );
                  setCost({
                    product,
                    amount: product.unitCost ?? "",
                    currency: product.costCurrency ?? product.currency,
                  });
                })}
              {access.readCost &&
                cost?.product.id === selected.id &&
                !access.writeCost && (
                  <Text style={styles.body}>
                    Birim maliyet ·{" "}
                    {cost.product.unitCost === null
                      ? "Belirtilmedi"
                      : cost.product.unitCost.replace(".", ",") +
                        " " +
                        cost.currency}
                  </Text>
                )}
              {access.readCost &&
                access.writeCost &&
                cost?.product.id === selected.id && (
                  <>
                    {field(
                      "Birim alış maliyeti · " + unitLabel[cost.product.unit],
                      cost.amount,
                      (amount) => setCost({ ...cost, amount }),
                    )}
                    {field("Maliyet para birimi", cost.currency, (currency) =>
                      setCost({
                        ...cost,
                        currency: currency.toUpperCase().slice(0, 3),
                      }),
                    )}
                    {button("Birim maliyetini kaydet", async () => {
                      const product = await businessInventory.saveProductCost(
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
                      setSelected({ ...selected, revision: product.revision });
                      setProducts((items) =>
                        items.map((item) =>
                          item.id === product.id
                            ? { ...item, revision: product.revision }
                            : item,
                        ),
                      );
                      setMessage("İleriye dönük birim maliyeti kaydedildi.");
                    })}
                  </>
                )}
              {access.manage && (
                <>
                  {field("Ürün adı", editName, setEditName)}
                  {field("Marka", editBrand, setEditBrand)}
                  {field(
                    "Renk kodu (isteğe bağlı)",
                    editColorCode,
                    setEditColorCode,
                  )}
                  {selected.unit !== "UNIT" &&
                    field(
                      `Ambalaj net miktarı (${unitLabel[selected.unit]})`,
                      editPackageNet,
                      setEditPackageNet,
                    )}
                  {field("Ürün fiyatı", editPrice, setEditPrice)}
                  {field("Düşük stok eşiği", editThreshold, setEditThreshold)}
                  <ProductPictureEditor
                    key={selected.id + ":" + selected.revision}
                    value={selected.publicThumbnail}
                    busy={busy}
                    run={run}
                    save={async (publicThumbnail) => {
                      await api.request(`${base}/${selected.id}`, "PATCH", {
                        expectedRevision: selected.revision,
                        publicThumbnail,
                      });
                      await refreshProduct(selected.id);
                      setMessage("Vitrin fotoğrafı güncellendi.");
                    }}
                  />
                  {button("Ürün bilgilerini kaydet", async () => {
                    const price = editPrice.trim().replace(",", "."),
                      threshold = editThreshold.trim().replace(",", "."),
                      net = editPackageNet.trim().replace(",", ".");
                    if (
                      !editName.trim() ||
                      editBrand.trim().length > 120 ||
                      (selected.unit !== "UNIT" &&
                        !!net &&
                        (!/^(?:0|[1-9]\d{0,11})(?:\.\d{1,3})?$/.test(net) ||
                          Number(net) <= 0)) ||
                      !/^(?:[A-Za-z0-9][A-Za-z0-9. /+_-]{0,39})?$/.test(
                        editColorCode.trim(),
                      ) ||
                      !/^\d{1,10}(?:\.\d{1,2})?$/.test(price) ||
                      !/^(?:0|[1-9]\d{0,11})(?:\.\d{1,3})?$/.test(threshold)
                    ) {
                      setMessage("Ürün adı, fiyat ve stok eşiğini kontrol et.");
                      return;
                    }
                    await api.request(`${base}/${selected.id}`, "PATCH", {
                      expectedRevision: selected.revision,
                      name: editName.trim(),
                      brand: editBrand.trim(),
                      colorCode: editColorCode.trim(),
                      ...(selected.unit !== "UNIT"
                        ? { packageNetQuantity: net }
                        : {}),
                      price,
                      lowStockThreshold: threshold,
                    });
                    setMessage("Ürün bilgileri kaydedildi.");
                    await refreshProduct(selected.id);
                  })}
                  {button(
                    selected.isPublic
                      ? "Ürünü müşterilerden gizle"
                      : "Ürünü müşteri kataloğunda göster",
                    async () => {
                      await api.request(`${base}/${selected.id}`, "PATCH", {
                        expectedRevision: selected.revision,
                        isPublic: !selected.isPublic,
                      });
                      await refreshProduct(selected.id);
                      setMessage("Ürünün katalog görünürlüğü kaydedildi.");
                    },
                  )}
                  {button(
                    selected.isActive ? "Ürünü pasife al" : "Ürünü aktifleştir",
                    async () => {
                      await api.request(`${base}/${selected.id}`, "PATCH", {
                        expectedRevision: selected.revision,
                        isActive: !selected.isActive,
                      });
                      await refreshProduct(selected.id);
                      setMessage("Ürün durumu kaydedildi.");
                    },
                  )}
                  {button(
                    selected.b2bAvailable
                      ? "Ürünü B2B kataloğundan kaldır"
                      : "Ürünü B2B kataloğuna ekle",
                    async () => {
                      await api.request(`${base}/${selected.id}`, "PATCH", {
                        expectedRevision: selected.revision,
                        b2bAvailable: !selected.b2bAvailable,
                      });
                      await refreshProduct(selected.id);
                      setMessage(
                        "B2B ürün görünürlüğü kaydedildi. Tedarikçi profilin açık olduğunda diğer işletmeler görebilir.",
                      );
                    },
                  )}
                </>
              )}
            </View>
          )}
        </>
      )}
      {access.manage && loaded && !selected && !pendingImport && (
        <View style={styles.card}>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={
              importOpen ? "Toplu ürün eklemeyi kapat" : "Toplu ürün ekle"
            }
            accessibilityState={{ expanded: importOpen, disabled: busy }}
            disabled={busy}
            style={styles.listHeader}
            onPress={() => setImportOpen((open) => !open)}
          >
            <Text style={styles.heading}>Toplu ürün ekle</Text>
            <Text style={styles.restockText}>{importOpen ? "−" : "›"}</Text>
          </Pressable>
          {importOpen && (
            <>
              {access.writeCost &&
                button(
                  supplies
                    ? "Standart ürün listesine geç"
                    : "Adet ve gramla sarf açılışı",
                  async () => {
                    setSupplies(!supplies);
                    setOpeningConfirmation(undefined);
                    editCount(undefined);
                    setSupplyValue(undefined);
                    setPreview([]);
                    setMessage("");
                  },
                )}
              {supplies ? (
                <Text style={styles.body}>
                  Her satıra ürün kodu, ad, tam paket veya adet sayısı, bir
                  paket ya da adet alış tutarı (TL) ve paket gramını gir. Tek
                  tek kullanılan ürünlerde beşinci sütuna ADET yaz. Gramla takip
                  edilen ürünlerde altıncı sütuna tüm açık ambalajlarda kalan
                  net gramı ekleyebilirsin. Açık paketleri tam paket sayısına
                  dahil etme. Satışa kapalı kayıtlar için satış fiyatı ve eşik
                  sıfırdır. Gram maliyeti altı ondalığa yuvarlanır. Varyantlı
                  ürünlerde altıncı sütundan sonra VARYANT, marka, renk kodu,
                  model, seri ve uzunluk (cm) sütunlarını kullan; boş hücreleri
                  koru.
                </Text>
              ) : (
                <Text style={styles.body}>
                  Başlıksız en fazla 50 satır yapıştır. Sütun sırası ürün kodu,
                  ad, marka, fiyat, para birimi, birim (UNIT / ML / G) ve eşik.
                  {access.writeCost
                    ? " Sonuna açılış miktarı ve birim maliyet ekleyebilirsin. Boş maliyet bilinmiyor kabul edilir."
                    : " Sonuna açılış miktarını ekleyebilirsin. Maliyet sütununu boş bırak."}{" "}
                  Boş stok sıfır kabul edilir. Dokuzuncu sütundan sonra VARYANT,
                  renk kodu, model, seri, uzunluk (cm) ve net paket miktarı (g /
                  ml) ekleyebilirsin; boş hücreleri koru.
                </Text>
              )}
              <TextInput
                accessibilityLabel="Toplu ürün satırları"
                multiline
                style={[styles.input, styles.paste]}
                editable={!busy && !countEdit}
                value={paste}
                onChangeText={(value) => {
                  setPaste(value);
                  setOpeningConfirmation(undefined);
                  editCount(undefined);
                  setSupplyValue(undefined);
                  setPreview([]);
                }}
                maxLength={50000}
                placeholderTextColor={palette.muted}
                placeholder="Tablodan kopyalanan satırları yapıştır"
              />
              {!countEdit &&
                button("Ürün listesini önizle", async () => {
                  setOpeningConfirmation(undefined);
                  try {
                    if (supplies) {
                      const { products, ...values } =
                        businessInventory.previewSupplyOpening(paste);
                      setPreview(products);
                      setSupplyValue(
                        supplyReview(
                          { products, ...values },
                          supplyValue?.origin,
                        ),
                      );
                    } else {
                      const products = parseProductRows(paste);
                      if (!access.canImport(products))
                        throw new Error(
                          "Maliyet eklemek için finans yönetimi yetkisi gerekiyor.",
                        );
                      setPreview(products);
                    }
                    setMessage("");
                  } catch (error) {
                    setPreview([]);
                    setMessage(
                      error instanceof Error
                        ? error.message
                        : "Listeyi kontrol et.",
                    );
                  }
                })}
              {!!preview.length && (
                <View style={styles.card}>
                  <Text style={styles.heading}>
                    {countEdit
                      ? "Sayım düzenleniyor"
                      : openingNeedsConfirmation && !countConfirmed
                        ? "Açılış taslağı · fiziki sayım bekliyor"
                        : preview.length + " ürün eklenmeye hazır"}
                  </Text>
                  {supplies &&
                    access.writeCost &&
                    supplyValue &&
                    !countEdit && (
                      <View style={{ gap: 6 }}>
                        <Text style={styles.body}>
                          {Object.keys(supplyValue.looseGrams).length
                            ? "Tam paket ve adet alış toplamı"
                            : "Alış toplamı"}{" "}
                          · {supplyValue.purchase}
                        </Text>
                        {!!Object.keys(supplyValue.looseGrams).length && (
                          <>
                            <Text style={styles.body}>
                              Açık ambalajların değeri · {supplyValue.openValue}
                            </Text>
                            <Text style={styles.body}>
                              Sayım toplamı · {supplyValue.counted}
                            </Text>
                            <Text style={styles.body}>
                              Açık gramlar paket fiyatıyla değerlenir. Alış
                              toplamına eklenmez.
                            </Text>
                          </>
                        )}
                        {supplyValue.changed > 0 && (
                          <View
                            accessibilityLiveRegion="polite"
                            style={{ gap: 4 }}
                          >
                            <Text style={styles.body}>
                              İlk önizleme ·{" "}
                              {formatMinorUnits(
                                supplyValue.origin.minor,
                                "TRY",
                                2,
                              )}
                            </Text>
                            <Text style={styles.heading}>
                              Sayım farkı ·{" "}
                              {supplyValue.deltaMinor !== "0" &&
                              !supplyValue.deltaMinor.startsWith("-")
                                ? "+"
                                : ""}
                              {formatMinorUnits(
                                supplyValue.deltaMinor,
                                "TRY",
                                2,
                              )}
                            </Text>
                            <Text style={styles.body}>
                              {supplyValue.changed} ürünün miktarı değişti. Bu
                              fark gram maliyeti yuvarlamasını içermez.
                            </Text>
                          </View>
                        )}
                        {supplyValue.rounding && (
                          <Text accessibilityRole="alert" style={styles.body}>
                            Gram maliyetinden kaynaklanan yuvarlama farkı ·{" "}
                            {supplyValue.rounding}
                            {"\n"}
                            Kaydedilecek stok değeri · {supplyValue.converted}
                            {"\n"}
                            Kaydetmeden önce farkı kontrol et.
                          </Text>
                        )}
                      </View>
                    )}
                  {preview.map((p, index) => (
                    <View
                      key={p.sku}
                      style={{
                        gap: 6,
                        borderTopWidth: 1,
                        borderColor: palette.border,
                        paddingTop: 10,
                      }}
                    >
                      <Text style={styles.heading}>{p.name}</Text>
                      <Text style={styles.body}>
                        {productVariantLabel({ ...p, brand: p.brand ?? null })}
                      </Text>
                      <Text style={styles.body}>
                        {supplies
                          ? p.packageNetQuantity
                            ? p.packageNetQuantity.replace(".", ",") +
                              " g / paket"
                            : "Adet"
                          : formatPrice(p.price, p.currency)}
                        {!supplies && p.packageNetQuantity
                          ? ` · ${p.packageNetQuantity.replace(".", ",")} ${unitLabel[p.unit]} / paket`
                          : ""}
                        {"\n"}Açılış{" "}
                        {p.openingQuantity?.replace(".", ",") ?? "0"}{" "}
                        {unitLabel[p.unit]}
                        {supplies && supplyValue?.looseGrams[p.sku]
                          ? " (açık ambalajlardan " +
                            supplyValue.looseGrams[p.sku]?.replace(".", ",") +
                            " g dahil)"
                          : ""}{" "}
                        · Birim maliyet{" "}
                        {p.unitCost === undefined
                          ? "belirtilmedi"
                          : p.unitCost.replace(".", ",") + " " + p.currency}
                      </Text>
                      {supplies &&
                        supplyValue?.origin.quantities.has(p.sku) &&
                        supplyValue.origin.quantities.get(p.sku) !==
                          p.openingQuantity && (
                          <Text style={styles.body}>
                            İlk miktar ·{" "}
                            {supplyValue.origin.quantities
                              .get(p.sku)
                              ?.replace(".", ",")}{" "}
                            {unitLabel[p.unit]}
                          </Text>
                        )}
                      {supplies && access.writeCost && !countEdit && (
                        <Pressable
                          accessibilityRole="button"
                          accessibilityLabel={
                            p.name + " · " + p.sku + " · Sayımı düzelt"
                          }
                          disabled={busy}
                          style={{ minHeight: 44, justifyContent: "center" }}
                          onPress={() => {
                            setOpeningConfirmation(undefined);
                            const cells = paste
                              .replace(/\r\n?/g, "\n")
                              .split("\n")
                              .at(index)
                              ?.split("\t");
                            editCount({
                              sku: p.sku,
                              count: cells?.[2]?.trim() ?? "",
                              loose: cells?.[5]?.trim() ?? "",
                            });
                          }}
                        >
                          <Text
                            style={{
                              color: palette.lavender,
                              fontWeight: "600",
                            }}
                          >
                            Sayımı düzelt
                          </Text>
                        </Pressable>
                      )}
                      {supplies && countEdit?.sku === p.sku && (
                        <View style={{ gap: 8 }}>
                          <Text style={styles.body}>
                            {p.unit === "G" ? "Kapalı paket sayısı" : "Adet"}
                          </Text>
                          {field(
                            p.unit === "G" ? "Kapalı paket sayısı" : "Adet",
                            countEdit.count,
                            (count) =>
                              editCount({
                                ...countEdit,
                                count,
                                error: undefined,
                              }),
                          )}
                          {p.unit === "G" && (
                            <>
                              <Text style={styles.body}>
                                Tüm açık paketlerde kalan gram
                              </Text>
                              {field("Açık gram", countEdit.loose, (loose) =>
                                editCount({
                                  ...countEdit,
                                  loose,
                                  error: undefined,
                                }),
                              )}
                            </>
                          )}
                          {!!countEdit.error && (
                            <Text accessibilityRole="alert">
                              {countEdit.error}
                            </Text>
                          )}
                          <Text style={styles.body}>
                            Yeni miktar ve toplamı görmek için önizlemeyi
                            güncelle. Bu adım stok kaydetmez.
                          </Text>
                          {button("Önizlemeyi güncelle", async () => {
                            try {
                              const { input, ...opening } = recountSupply(
                                paste,
                                p.sku,
                                countEdit.count,
                                countEdit.loose,
                              );
                              setPaste(input);
                              setOpeningConfirmation(undefined);
                              setPreview(opening.products);
                              setSupplyValue(
                                supplyReview(opening, supplyValue?.origin),
                              );
                              editCount(undefined);
                            } catch {
                              editCount({
                                ...countEdit,
                                error:
                                  p.unit === "G"
                                    ? "Paket sayısını tam sayı, gramı en fazla üç ondalık basamakla gir."
                                    : "Adedi sıfır veya pozitif tam sayı olarak gir.",
                              });
                            }
                          })}
                          <Pressable
                            accessibilityRole="button"
                            disabled={busy}
                            style={{ minHeight: 44, justifyContent: "center" }}
                            onPress={() => editCount(undefined)}
                          >
                            <Text>Vazgeç</Text>
                          </Pressable>
                        </View>
                      )}
                    </View>
                  ))}
                  <Text style={styles.body}>
                    Yeni ürünler işletmeye özel kaydedilir. Müşteri
                    görünürlüğünü ürün kartından açabilirsin.
                  </Text>
                  {openingNeedsConfirmation && !countEdit && (
                    <Pressable
                      accessibilityRole="checkbox"
                      accessibilityState={{
                        checked: countConfirmed,
                        disabled: busy,
                      }}
                      disabled={busy}
                      onPress={() =>
                        setOpeningConfirmation(
                          countConfirmed ? undefined : { scope, source: paste },
                        )
                      }
                      style={{
                        minHeight: 44,
                        flexDirection: "row",
                        alignItems: "center",
                        gap: 9,
                      }}
                    >
                      <Text style={{ color: palette.lavender, fontSize: 20 }}>
                        {countConfirmed ? "☑" : "☐"}
                      </Text>
                      <Text style={{ flex: 1 }}>
                        Fiziksel sayımı yaptım; miktarları ve varsa açık
                        ambalajları kontrol ettim.
                      </Text>
                    </Pressable>
                  )}
                  {!countEdit &&
                    (!openingNeedsConfirmation || countConfirmed) &&
                    button("Önizlenen ürünleri onayla ve kaydet", async () => {
                      if (
                        openingNeedsConfirmation &&
                        !openingConfirmed(openingConfirmation, scope, paste)
                      )
                        return;
                      const command =
                        pendingImportStore.get(scope) ??
                        businessInventory.prepareProductImport(
                          businessId,
                          randomUUID(),
                          paste,
                          supplies ? "supplies" : "catalog",
                        );
                      await submitImport(command);
                    })}
                </View>
              )}
            </>
          )}
        </View>
      )}
    </View>
  );
}
const useStyles = createThemedStyles((palette) =>
  StyleSheet.create({
    panel: { gap: 14 },
    title: { color: palette.text, fontSize: 24, fontWeight: "600" },
    heading: {
      color: palette.text,
      fontSize: 17,
      lineHeight: 24,
      fontWeight: "600",
    },
    body: { color: palette.muted, fontSize: 13, lineHeight: 22 },
    price: { color: palette.lavender, fontSize: 18, fontWeight: "600" },
    card: {
      padding: 16,
      borderWidth: 1,
      borderColor: palette.border,
      borderRadius: 18,
      backgroundColor: palette.field,
      gap: 10,
    },
    selected: {
      borderColor: palette.lavender,
      backgroundColor: palette.raised,
    },
    productHeader: { flexDirection: "row", alignItems: "center", gap: 12 },
    productIcon: {
      width: 48,
      height: 48,
      borderRadius: 14,
      backgroundColor: palette.raised,
      alignItems: "center",
      justifyContent: "center",
    },
    productIdentity: { flex: 1, minWidth: 0 },
    listHeader: {
      minHeight: 44,
      flexDirection: "row",
      alignItems: "center",
      justifyContent: "space-between",
      gap: 6,
    },
    listRefresh: {
      flexDirection: "row",
      alignItems: "center",
      gap: 5,
      minHeight: 44,
      paddingHorizontal: 7,
    },
    listFilters: { flexDirection: "row", gap: 6 },
    listFilter: {
      flex: 1,
      minHeight: 44,
      alignItems: "center",
      justifyContent: "center",
      backgroundColor: palette.field,
      borderColor: palette.border,
      borderWidth: 1,
      borderRadius: 12,
      paddingHorizontal: 8,
    },
    listCard: {
      borderWidth: 1,
      borderColor: palette.border,
      backgroundColor: palette.field,
      borderRadius: 16,
      padding: 10,
      marginTop: 6,
      gap: 3,
    },
    listCritical: { borderColor: palette.lavender },
    listMain: { gap: 4, minHeight: 48 },
    listMetrics: {
      flexDirection: "row",
      alignItems: "center",
      gap: 12,
      paddingTop: 6,
      borderTopColor: palette.border,
      borderTopWidth: 1,
    },
    listMetric: { flex: 1, minWidth: 0 },
    listMeta: { color: palette.muted, fontSize: 12, lineHeight: 17 },
    listValue: { color: palette.text, fontSize: 16, fontWeight: "700" },
    listRestock: { flexDirection: "row", alignItems: "center", gap: 6 },
    listRestockAction: {
      minHeight: 44,
      justifyContent: "center",
      borderRadius: 11,
      backgroundColor: palette.raised,
      paddingHorizontal: 10,
    },
    restockText: { color: palette.lavender, fontSize: 13, lineHeight: 20 },
    historyLabel: { color: palette.muted, width: "100%", fontSize: 13 },
    historyRow: {
      flexDirection: "row",
      alignItems: "flex-start",
      flexWrap: "wrap",
      gap: 10,
      borderBottomWidth: 1,
      borderColor: palette.border,
      paddingVertical: 12,
    },
    metrics: { flexDirection: "row", flexWrap: "wrap", gap: 10 },
    metric: {
      minWidth: 105,
      flex: 1,
      padding: 10,
      borderRadius: 12,
      backgroundColor: palette.raised,
    },
    tab: {
      flexGrow: 1,
      minHeight: 48,
      borderWidth: 1,
      borderColor: palette.border,
      borderRadius: 12,
      alignItems: "center",
      justifyContent: "center",
      padding: 10,
    },
    tabText: { color: palette.text, fontWeight: "600" },
    row: { flexDirection: "row", flexWrap: "wrap", gap: 8 },
    button: {
      padding: 14,
      backgroundColor: palette.primary,
      borderRadius: 14,
      minHeight: 48,
      alignItems: "center",
    },
    buttonText: { color: "#fff", fontSize: 14, textAlign: "center" },
    input: {
      backgroundColor: palette.field,
      color: palette.text,
      borderWidth: 1,
      borderColor: palette.border,
      borderRadius: 14,
      padding: 14,
      minHeight: 50,
    },
    paste: { minHeight: 140, textAlignVertical: "top" },
    disabled: { opacity: 0.5 },
  }),
);

function PhysicalCount({
  scope,
  businessId,
  product,
  busy,
  blocked,
  onConfirm,
}: {
  scope: string;
  businessId: string;
  product: businessInventory.ScopedProduct;
  busy: boolean;
  blocked: boolean;
  onConfirm: (review: PhysicalCountReview) => void;
}) {
  const styles = useStyles();
  const palette = useOrzellPalette();
  const [packaged, setPackaged] = useState(false);
  const [total, setTotal] = useState("");
  const [whole, setWhole] = useState("");
  const [loose, setLoose] = useState("0");
  const [review, setReview] = useState<PhysicalCountReview>();
  const [error, setError] = useState("");
  const unit = unitLabel[product.unit];
  function invalidate() {
    setReview(undefined);
    setError("");
  }
  useEffect(() => {
    const listener = AppState.addEventListener("change", (state) => {
      if (state !== "active") {
        setReview(undefined);
        setTotal("");
        setWhole("");
        setLoose("0");
        setError("");
      }
    });
    return () => listener.remove();
  }, []);
  useEffect(() => {
    if (blocked) setReview(undefined);
  }, [blocked]);
  function field(
    label: string,
    value: string,
    change: (v: string) => void,
    integer = false,
  ) {
    return (
      <View>
        <Text style={styles.body}>{label}</Text>
        <TextInput
          accessibilityLabel={label}
          placeholder="0"
          placeholderTextColor={palette.muted}
          keyboardType={integer ? "number-pad" : "decimal-pad"}
          maxLength={integer ? 12 : 16}
          editable={!busy}
          style={styles.input}
          value={value}
          onChangeText={(v) => {
            change(v);
            invalidate();
          }}
        />
      </View>
    );
  }
  function action(label: string, action: () => void) {
    return (
      <Pressable
        accessibilityRole="button"
        accessibilityState={{ disabled: busy }}
        disabled={busy}
        style={[styles.button, busy && styles.disabled]}
        onPress={action}
      >
        <Text style={styles.buttonText}>{label}</Text>
      </Pressable>
    );
  }
  return (
    <View style={styles.card}>
      <Text accessibilityRole="header" style={styles.heading}>
        Fiziksel stok sayımı
      </Text>
      <Text style={styles.body}>
        Gerçek toplamı sayın. Yalnız fark stok hareketine kaydedilir.
      </Text>
      {blocked && (
        <Text accessibilityRole="alert" style={styles.body}>
          Önce bekleyen stok işlemini doğrulayın.
        </Text>
      )}
      {product.unit !== "UNIT" && !!product.packageNetQuantity && (
        <Pressable
          accessibilityRole="switch"
          accessibilityState={{ checked: packaged, disabled: busy }}
          disabled={busy}
          style={[styles.tab, packaged && styles.selected]}
          onPress={() => {
            setPackaged(!packaged);
            setTotal("");
            setWhole("");
            setLoose("0");
            invalidate();
          }}
        >
          <Text style={styles.tabText}>
            Kapalı paket ve açık miktarı ayrı say
          </Text>
        </Pressable>
      )}
      {packaged ? (
        <>
          <Text style={styles.body}>
            Bir kapalı paket: {product.packageNetQuantity} {unit}
          </Text>
          {field("Kapalı paket adedi", whole, setWhole, true)}
          {field("Ölçülen açık miktar (" + unit + ")", loose, setLoose)}
        </>
      ) : (
        field(
          "Sayılan gerçek toplam (" + unit + ")",
          total,
          setTotal,
          product.unit === "UNIT",
        )
      )}
      {!!error && (
        <Text accessibilityRole="alert" style={styles.body}>
          {error}
        </Text>
      )}
      {action("Sayım farkını önizle", () => {
        if (AppState.currentState !== "active") return;
        try {
          setReview(
            previewPhysicalCount(
              scope,
              businessId,
              product,
              packaged
                ? { wholePackages: whole, looseQuantity: loose }
                : { total },
            ),
          );
          setError("");
        } catch (cause) {
          setReview(undefined);
          setError(
            cause instanceof Error ? cause.message : "Sayımı kontrol edin.",
          );
        }
      })}
      {review && (
        <View style={styles.card}>
          <Text style={styles.body}>
            Kayıtlı: {review.before} {unit}
          </Text>
          <Text style={styles.heading}>
            Sayılan: {review.counted} {unit}
          </Text>
          {review.command ? (
            <>
              <Text accessibilityLiveRegion="polite" style={styles.body}>
                {review.command.direction === "IN" ? "Giriş" : "Çıkış"}:{" "}
                {review.command.quantity} {unit}
              </Text>
              {action("Farkı onayla ve kaydet", () => {
                if (AppState.currentState !== "active") return;
                setReview(undefined);
                onConfirm(review);
              })}
            </>
          ) : (
            <Text accessibilityLiveRegion="polite" style={styles.body}>
              Fark yok. Stok hareketi oluşturulmayacak.
            </Text>
          )}
        </View>
      )}
    </View>
  );
}

function MyProofs({
  api,
  actorId,
  businessId,
  zone,
}: {
  api: MvpApiClient;
  actorId: string;
  businessId: string;
  zone: string;
}) {
  const [page, setPage] = useState<businessInventory.StockProofPage | null>();
  const [open, toggle] = useState(false);
  const reader = useMemo(
    () => businessInventory.stockProofReader(api, businessId, actorId, setPage),
    [api, businessId, actorId],
  );
  const styles = useStyles();
  useEffect(() => {
    const change = (state: string | null) => {
      if (state === "active") void reader.read();
      else reader.clear();
    };
    const listener = AppState.addEventListener("change", change);
    change(AppState.currentState);
    return () => {
      listener.remove();
      reader.clear();
    };
  }, [reader]);
  const action = (title: string, press: () => void) => (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={title}
      style={[styles.button, { minHeight: 48 }]}
      onPress={press}
    >
      <Text style={styles.buttonText}>{title}</Text>
    </Pressable>
  );
  return (
    <View style={{ gap: 8 }}>
      <Pressable
        accessibilityRole="button"
        accessibilityState={{ expanded: open }}
        onPress={() => {
          if (!open) void reader.read();
          toggle(!open);
        }}
        style={[styles.listRefresh, { minHeight: 48 }]}
      >
        <Text style={styles.restockText}>
          {open ? "Makbuzları kapat" : "Stok makbuzlarım"}
        </Text>
      </Pressable>
      {open && (
        <>
          <Text style={styles.body}>{businessInventory.stockProofNotice}</Text>
          {page === null ? (
            <Text accessibilityRole="alert">Makbuzlar alınamadı.</Text>
          ) : page === undefined ? (
            <Text>Makbuzlar kontrol ediliyor…</Text>
          ) : !page.items.length ? (
            <Text>Gösterilecek makbuz bulunamadı.</Text>
          ) : (
            page.items.map((item) => (
              <View key={item.id} style={{ gap: 4, paddingVertical: 8 }}>
                <Text style={{ fontWeight: "600" }}>
                  {new Date(item.createdAt).toLocaleString("tr-TR", {
                    timeZone: zone,
                  })}
                </Text>
                <Text>{item.summary}</Text>
                <Text selectable style={styles.body}>
                  Makbuz · {item.id}
                </Text>
              </View>
            ))
          )}
          {page !== undefined &&
            action("En son makbuzları getir", () => void reader.read())}
          {page?.nextCursor &&
            action(
              "Daha eski makbuzlar",
              () => void reader.read(page.nextCursor ?? undefined),
            )}
        </>
      )}
    </View>
  );
}
