import { useOpeningRead } from "./Comparisons";
import { visibleB2BRecords } from "./b2b-workspace-view";
import { PurchaseReceipt } from "./PurchaseReceipt";
import { StudioIcon } from "./StudioIcon";
import { useRef, useState } from "react";
import { Image, Pressable, StyleSheet, TextInput, View } from "react-native";
import {
  b2bEstimate,
  b2bPicture,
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
import {
  AppText as Text,
  formatPrice,
  createThemedStyles,
  useOrzellPalette,
} from "./ui";
const kinds: Record<SupplierKind, string> = {
  BRAND: "Marka",
  MANUFACTURER: "Üretici",
  DISTRIBUTOR: "Distribütör",
  WHOLESALER: "Toptancı",
};
const units = { UNIT: "adet", ML: "ml", G: "g" };
const statusNames = {
  REQUESTED: "Yanıt bekliyor",
  QUOTED: "Fiyat teklifi geldi",
  DECLINED: "Reddedildi",
  CANCELLED: "İptal edildi",
};
export function BusinessB2B({
  api,
  businessId,
  busy: parentBusy,
  run,
  onShowDetails,
  onOpenInventory,
  restockNeed,
}: {
  api: MvpApiClient;
  businessId: string;
  busy: boolean;
  onShowDetails: () => void;
  onOpenInventory: () => void;
  restockNeed?: { query: string; unit: B2BProduct["unit"] };
  run: (action: () => Promise<void>) => Promise<void>;
}) {
  const firstSearch = useOpeningRead(() => search());
  const busy = parentBusy || firstSearch === "loading";
  const styles = useStyles();
  const palette = useOrzellPalette();
  const [section, setSection] = useState<"catalog" | "quotes" | "profile">(
    "catalog",
  );
  const [query, setQuery] = useState(restockNeed?.query ?? "");
  const [searchMode, setSearchMode] = useState<"supplier" | "product">(
    restockNeed ? "product" : "supplier",
  );
  const [catalogFilter, setCatalogFilter] = useState({
    query: restockNeed?.query ?? "",
    mode: restockNeed ? ("product" as const) : ("supplier" as const),
    unit: restockNeed?.unit,
  });
  const [suppliers, setSuppliers] = useState<B2BSupplier[]>([]);
  const [supplierCursor, setSupplierCursor] = useState<string | null>(null);
  const [searched, setSearched] = useState(false);
  const [supplier, setSupplier] = useState<B2BSupplier | null>(null);
  const [products, setProducts] = useState<B2BProduct[]>([]);
  const [productCursor, setProductCursor] = useState<string | null>(null);
  const [product, setProduct] = useState<B2BProduct | null>(null);
  const [quantity, setQuantity] = useState("");
  const estimate = product && b2bEstimate(product, quantity);
  const [gridWidth, setGridWidth] = useState(0);
  const [failedImages, setFailedImages] = useState<Set<string>>(
    () => new Set(),
  );
  const columns = !product && gridWidth >= 286 ? 2 : 1;
  const [note, setNote] = useState("");
  const [message, setMessage] = useState("");
  const [quotes, setQuotes] = useState<B2BQuote[]>([]);
  const [quoteCursor, setQuoteCursor] = useState<string | null>(null);
  const [quoteSide, setQuoteSide] = useState<B2BQuoteSide>("BUYER");
  const [quotesLoaded, setQuotesLoaded] = useState(false);
  const [ordersOnly, setOrdersOnly] = useState(false);
  const [quote, setQuote] = useState<B2BQuote | null>(null);
  const [replyPrice, setReplyPrice] = useState("");
  const [replyCurrency, setReplyCurrency] = useState("");
  const [replyNote, setReplyNote] = useState("");
  const [profile, setProfile] = useState<SupplierProfile | null>(null);
  const [profileLoaded, setProfileLoaded] = useState(false);
  const [kind, setKind] = useState<SupplierKind | null>(null);
  const [description, setDescription] = useState("");
  const [listed, setListed] = useState(false);
  const keys = useRef(new Map<string, string>());
  const base = `/businesses/${businessId}/b2b`;
  const button = (label: string, action: () => Promise<void>) => (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      disabled={busy}
      onPress={() => void run(action)}
      style={[styles.button, busy && styles.disabled]}
    >
      <Text style={styles.action}>{label}</Text>
    </Pressable>
  );
  const field = (
    label: string,
    value: string,
    change: (value: string) => void,
    maxLength = 1000,
  ) => (
    <TextInput
      accessibilityLabel={label}
      placeholder={label}
      placeholderTextColor={palette.muted}
      value={value}
      onChangeText={change}
      editable={!busy}
      maxLength={maxLength}
      style={styles.input}
    />
  );
  const operationKey = (payload: unknown) => {
    const text = JSON.stringify(payload);
    let key = keys.current.get(text);
    if (!key) {
      key = `b2b-${Date.now()}-${Math.random().toString(36).slice(2)}`;
      keys.current.set(text, key);
    }
    return key;
  };
  function showReceipt(receipt: B2BQuote, party: B2BQuoteSide) {
    if (quoteSide === party) {
      setQuotes((items) =>
        items.map((item) => (item.id === receipt.id ? receipt : item)),
      );
    } else {
      setQuotes([]);
      setQuoteCursor(null);
      setQuotesLoaded(false);
    }
    setQuoteSide(party);
    setQuote(receipt);
    setReplyPrice("");
    setReplyCurrency("");
    setReplyNote("");
    setSection("quotes");
    setOrdersOnly(!!receipt.orderRecordedAt);
    onShowDetails();
  }
  async function loadQuotes(side: B2BQuoteSide, more = false) {
    const page = await api.request<ProductPage<B2BQuote>>(
      `${base}/quotes?side=${side}${more && quoteCursor ? `&after=${encodeURIComponent(quoteCursor)}` : ""}`,
    );
    if (!page.items.every((item) => b2bQuoteBelongsTo(item, businessId, side)))
      throw new Error("Teklif kapsamı doğrulanamadı.");
    setQuotes(
      more
        ? [
            ...quotes,
            ...page.items.filter((p) => !quotes.some((old) => old.id === p.id)),
          ]
        : page.items,
    );
    setQuoteCursor(page.nextCursor);
    setQuoteSide(side);
    setQuotesLoaded(true);
    setQuote(null);
    setReplyPrice("");
    setReplyCurrency("");
    setReplyNote("");
  }
  async function search(more = false) {
    const filter = more
      ? catalogFilter
      : { query, mode: searchMode, unit: restockNeed?.unit };
    const params = b2bCatalogSearchParams(
      filter,
      "suppliers",
      more ? supplierCursor : null,
    );
    const page = await api.request<ProductPage<B2BSupplier>>(
      `${base}/suppliers?${params}`,
    );
    validateCatalogPage(page, "suppliers", more ? supplierCursor : null);
    setSuppliers(
      more
        ? [
            ...suppliers,
            ...page.items.filter(
              (p) => !suppliers.some((old) => old.id === p.id),
            ),
          ]
        : page.items,
    );
    setSupplierCursor(page.nextCursor);
    setCatalogFilter(filter);
    setSearched(true);
    if (!more) {
      setSupplier(null);
      setProducts([]);
      setProduct(null);
      setQuantity("");
      setNote("");
    }
  }
  async function loadProducts(selected: B2BSupplier, more = false) {
    const params = b2bCatalogSearchParams(
      catalogFilter,
      "products",
      more ? productCursor : null,
    );
    const page = await api.request<ProductPage<B2BProduct>>(
      `${base}/suppliers/${selected.id}/products?${params}`,
    );
    validateCatalogPage(page, "products", more ? productCursor : null);
    setSupplier(selected);
    setProducts(
      more
        ? [
            ...products,
            ...page.items.filter(
              (p) => !products.some((old) => old.id === p.id),
            ),
          ]
        : page.items,
    );
    setProductCursor(page.nextCursor);
    if (!more) {
      setProduct(null);
      setQuantity("");
      setNote("");
      onShowDetails();
    }
  }
  return (
    <View style={styles.panel}>
      <Text accessibilityRole="header" style={styles.title}>
        B2B Merkezi
      </Text>
      <Text style={styles.body}>
        Tedarik, teklif ve siparişlerini tek yerden yönet.
      </Text>
      {!!message && (
        <Text accessibilityRole="alert" style={styles.body}>
          {message}
        </Text>
      )}
      <View accessibilityRole="tablist" style={styles.sections}>
        {(
          [
            ["catalog", "Pazar", "discover"],
            ["quotes", "Teklifler", "inventory"],
            ["orders", "Siparişler", "bookings"],
            ["profile", "Firma profilim", "customers"],
          ] as const
        ).map(([value, label, icon]) => (
          <Pressable
            key={value}
            accessibilityRole="tab"
            accessibilityState={{
              selected:
                value === "orders"
                  ? section === "quotes" && ordersOnly
                  : section === value && (value !== "quotes" || !ordersOnly),
            }}
            disabled={busy}
            style={[
              styles.sectionTile,
              (value === "orders"
                ? section === "quotes" && ordersOnly
                : section === value && (value !== "quotes" || !ordersOnly)) &&
                styles.selected,
            ]}
            onPress={() => {
              setSection(value === "orders" ? "quotes" : value);
              if (value === "orders" || value === "quotes") {
                setOrdersOnly(value === "orders");
                if (!quotesLoaded && !quote)
                  void run(() => loadQuotes("BUYER"));
              }
            }}
          >
            <StudioIcon name={icon} size={24} />
            <Text style={styles.tileLabel}>{label}</Text>
          </Pressable>
        ))}
      </View>
      {section === "catalog" && (
        <>
          {!supplier && (
            <View style={styles.card}>
              <Text accessibilityRole="header" style={styles.heading}>
                Tedarikçi bul
              </Text>
              {!restockNeed && (
                <View style={styles.sections}>
                  {(["supplier", "product"] as const).map((mode) => (
                    <Pressable
                      key={mode}
                      accessibilityRole="button"
                      accessibilityState={{ selected: searchMode === mode }}
                      disabled={busy}
                      style={[
                        styles.filter,
                        searchMode === mode && styles.selected,
                      ]}
                      onPress={() => {
                        if (mode === searchMode) return;
                        setSearchMode(mode);
                        setSuppliers([]);
                        setSearched(false);
                        setSupplierCursor(null);
                        setSupplier(null);
                        setProducts([]);
                        setProduct(null);
                        setQuantity("");
                        setNote("");
                      }}
                    >
                      <Text style={styles.tileLabel}>
                        {mode === "supplier" ? "Tedarikçi" : "Ürün / SKU"}
                      </Text>
                    </Pressable>
                  ))}
                </View>
              )}
              {field(
                searchMode === "product"
                  ? "Ürün adı veya stok kodu"
                  : "Tedarikçi adı",
                query,
                (value) => {
                  setQuery(value);
                  setSuppliers([]);
                  setSearched(false);
                  setSupplierCursor(null);
                  setSupplier(null);
                  setProducts([]);
                  setProduct(null);
                  setQuantity("");
                  setNote("");
                },
                120,
              )}
              {restockNeed && (
                <Text style={styles.body}>
                  Stok birimi · {units[restockNeed.unit]}
                </Text>
              )}
              {firstSearch === "loading" && (
                <Text accessibilityLiveRegion="polite">
                  Uygun tedarikçiler aranıyor…
                </Text>
              )}
              {firstSearch === "failed" && !searched && (
                <Text accessibilityRole="alert">
                  Tedarikçiler alınamadı. Tekrar arayabilirsin.
                </Text>
              )}
              {button("Tedarikçileri ara", () => search())}
              {searched && !suppliers.length && (
                <Text style={styles.body}>
                  Aramana uygun açık tedarikçi profili yok.
                </Text>
              )}
              {!supplier &&
                suppliers.map((s) => (
                  <View key={s.id} style={styles.card}>
                    <View style={styles.identity}>
                      <View style={styles.symbol}>
                        <StudioIcon name="customers" />
                      </View>
                      <View style={styles.identityText}>
                        <Text style={styles.heading}>{s.name}</Text>
                        <Text style={styles.body}>
                          {kinds[s.supplierProfile.kind]} ·{" "}
                          {s.isVerified
                            ? "Doğrulanmış işletme"
                            : "Doğrulama bekliyor"}
                        </Text>
                      </View>
                    </View>
                    <Text style={styles.body}>
                      {s.supplierProfile.description}
                    </Text>
                    {button(`${s.name} B2B ürünlerini gör`, () =>
                      loadProducts(s),
                    )}
                  </View>
                ))}
              {!supplier &&
                !!supplierCursor &&
                button("Diğer tedarikçileri yükle", () => search(true))}
            </View>
          )}
          {supplier && (
            <View style={styles.card}>
              <Pressable
                accessibilityRole="button"
                disabled={busy}
                style={styles.filter}
                onPress={() => {
                  setSupplier(null);
                  setProducts([]);
                  setProduct(null);
                  setQuantity("");
                  setNote("");
                }}
              >
                <Text style={styles.tileLabel}>Tedarikçi listesine dön</Text>
              </Pressable>
              <Text accessibilityRole="header" style={styles.heading}>
                {supplier.name} · Ürünler
              </Text>
              {!!catalogFilter.query.trim() &&
                catalogFilter.mode === "product" && (
                  <Text style={styles.body}>
                    Aranan ürün · {catalogFilter.query.trim()}
                  </Text>
                )}
              {!products.length && (
                <Text style={styles.body}>
                  Bu aramaya uygun B2B ürünü bulunamadı.
                </Text>
              )}
              <View
                onLayout={(e) => setGridWidth(e.nativeEvent.layout.width)}
                style={{
                  flexDirection: "row",
                  flexWrap: "wrap",
                  justifyContent: "space-between",
                }}
              >
                {(product ? [product] : products).map((p) => {
                  const uri = b2bPicture(p.b2bThumbnail);
                  return (
                    <Pressable
                      key={p.id}
                      accessibilityRole="button"
                      accessibilityLabel={
                        p.name +
                        " · " +
                        b2bVariantLabel(p) +
                        " · " +
                        formatPrice(p.price, p.currency) +
                        " / " +
                        units[p.unit] +
                        " · " +
                        (product ? "Seçildi" : "Teklif iste")
                      }
                      accessibilityState={{
                        selected: !!product,
                        disabled: busy || !!product,
                      }}
                      disabled={busy || !!product}
                      onPress={() => {
                        setProduct(p);
                        setQuantity("");
                        setNote("");
                        setMessage("");
                        onShowDetails();
                      }}
                      style={[
                        styles.card,
                        {
                          width: columns === 2 ? "48.5%" : "100%",
                          padding: 10,
                          marginBottom: 10,
                          gap: 5,
                        },
                        !!product && styles.selected,
                      ]}
                    >
                      {uri && !failedImages.has(p.id) ? (
                        <Image
                          accessible={false}
                          source={{ uri }}
                          resizeMode="contain"
                          style={{
                            height: product ? 104 : 124,
                            width: "100%",
                            borderRadius: 12,
                            backgroundColor: palette.surface,
                          }}
                          onError={() =>
                            setFailedImages((current) =>
                              new Set(current).add(p.id),
                            )
                          }
                        />
                      ) : (
                        <View
                          style={[
                            styles.symbol,
                            { width: "100%", height: product ? 56 : 124 },
                          ]}
                        >
                          <StudioIcon name="inventory" size={28} />
                        </View>
                      )}
                      <Text
                        style={styles.heading}
                        numberOfLines={product ? undefined : 2}
                      >
                        {p.name}
                      </Text>
                      <Text
                        style={styles.body}
                        numberOfLines={product ? undefined : 2}
                      >
                        {b2bVariantLabel(p)}
                      </Text>
                      {!!p.description && (
                        <Text
                          style={styles.body}
                          numberOfLines={product ? undefined : 2}
                        >
                          {p.description}
                        </Text>
                      )}
                      <Text style={[styles.price, { marginTop: "auto" }]}>
                        {formatPrice(p.price, p.currency)} / {units[p.unit]}
                      </Text>
                      {!product && (
                        <View
                          style={{
                            borderRadius: 12,
                            backgroundColor: palette.raised,
                            paddingVertical: 11,
                            marginTop: 4,
                          }}
                        >
                          <Text style={styles.tileLabel}>Teklif iste ›</Text>
                        </View>
                      )}
                    </Pressable>
                  );
                })}
              </View>
              {!product &&
                !!productCursor &&
                button("Diğer B2B ürünlerini yükle", () =>
                  loadProducts(supplier, true),
                )}
              {product &&
                button("Ürün listesine dön", async () => {
                  setProduct(null);
                  setQuantity("");
                  setNote("");
                })}
              {product && (
                <>
                  <Text style={styles.body}>
                    Talep yalnızca fiyat teklifi ister; ödeme veya stok
                    rezervasyonu oluşturmaz.
                  </Text>
                  {field(
                    `Talep miktarı (${units[product.unit]})`,
                    quantity,
                    setQuantity,
                    30,
                  )}
                  {estimate && (
                    <View accessibilityLiveRegion="polite">
                      <Text style={styles.price}>
                        Tahmini katalog tutarı · {estimate}
                      </Text>
                      <Text style={styles.body}>
                        Kesin fiyatı tedarikçi teklifinde belirtir.
                      </Text>
                    </View>
                  )}
                  {field("Tedarikçiye not", note, setNote)}
                  {button("Teklif talebini gönder", async () => {
                    const amount = quantity.trim().replace(",", ".");
                    if (
                      !/^(?:0|[1-9]\d{0,11})(?:\.\d{1,3})?$/.test(amount) ||
                      Number(amount) <= 0 ||
                      (product.unit === "UNIT" &&
                        !Number.isInteger(Number(amount)))
                    ) {
                      setMessage(
                        "Pozitif miktar gir. Adet biriminde tam sayı kullan.",
                      );
                      return;
                    }
                    const payload = {
                      supplierBusinessId: supplier.id,
                      productId: product.id,
                      quantity: amount,
                      expectedVariant: b2bVariantKey(product),
                      note: note.trim(),
                    };
                    const receipt = await api.request<B2BQuote>(
                      `${base}/quotes`,
                      "POST",
                      {
                        ...payload,
                        idempotencyKey: operationKey(payload),
                      },
                    );
                    verifyB2BQuoteReceipt(receipt, businessId, "BUYER", {
                      supplierBusinessId: supplier.id,
                      productId: product.id,
                    });
                    verifyB2BRequestedVariant(receipt, product);
                    keys.current.delete(JSON.stringify(payload));
                    setProduct(null);
                    setQuantity("");
                    setNote("");
                    setMessage(
                      "Teklif talebi kaydedildi. Henüz sipariş oluşmadı.",
                    );
                    showReceipt(receipt, "BUYER");
                  })}
                </>
              )}
            </View>
          )}
        </>
      )}
      {section === "quotes" && (
        <View style={styles.card}>
          <Text style={styles.heading}>
            {ordersOnly ? "Siparişler" : "Teklifler ve siparişler"}
          </Text>
          {ordersOnly && quotesLoaded && (
            <Text style={styles.body}>
              {visibleB2BRecords(quotes, true).length} kayıtlı sipariş
              {quoteCursor ? " · yüklenen kayıtlar" : ""}
            </Text>
          )}
          {quotesLoaded && (
            <Text style={styles.body}>
              {quoteSide === "BUYER"
                ? "Gönderdiğim talepler"
                : "Gelen talepler"}
              {quotes.length ? "" : " · Henüz kayıt yok"}
            </Text>
          )}
          {!ordersOnly && quotesLoaded && quotes.length > 0 && (
            <View style={styles.card}>
              <Text style={styles.heading}>
                {quotes.filter((x) => x.status === "REQUESTED").length} yanıt
                bekliyor
              </Text>
              <Text style={styles.body}>
                {
                  quotes.filter(
                    (x) => x.status === "QUOTED" && !x.orderRecordedAt,
                  ).length
                }{" "}
                fiyat geldi ·{" "}
                {
                  quotes.filter(
                    (x) => x.orderRecordedAt && x.status === "QUOTED",
                  ).length
                }{" "}
                sipariş{quoteCursor ? " · yüklenenler" : ""}
              </Text>
            </View>
          )}
          {button("Alımlarım", () => loadQuotes("BUYER"))}
          {button("Gelen talepler", () => loadQuotes("SUPPLIER"))}
          {quote && (
            <View style={styles.card}>
              {ordersOnly && !quote.orderRecordedAt && (
                <Text style={styles.body}>
                  Açık teklif işlemi · Mevcut işlem ayrıntıları korunuyor.
                </Text>
              )}
              <Text style={styles.heading}>{quote.productName} · Talep</Text>
              <Text style={styles.body}>{b2bQuoteVariantLabel(quote)}</Text>
              <Text style={styles.body}>
                {quote.quantity} {units[quote.unit]} ·{" "}
                {statusNames[quote.status]}
              </Text>
              {!!quote.buyerNote && (
                <Text style={styles.body}>Alıcı notu: {quote.buyerNote}</Text>
              )}
              {!!quote.supplierNote && (
                <Text style={styles.body}>
                  Tedarikçi notu: {quote.supplierNote}
                </Text>
              )}
              {quote.quotedUnitPrice !== null && quote.currency && (
                <Text style={styles.price}>
                  Teklif edilen birim fiyat:{" "}
                  {formatPrice(quote.quotedUnitPrice, quote.currency)} /{" "}
                  {units[quote.unit]}
                </Text>
              )}
              {quoteSide === "BUYER" && quote.status === "QUOTED" && (
                <PurchaseReceipt
                  key={quote.id + ":" + quote.revision}
                  api={api}
                  businessId={businessId}
                  quote={quote}
                  run={run}
                  button={button}
                  field={field}
                  onSaved={(saved) => showReceipt(saved, "BUYER")}
                />
              )}
              {quoteSide === "BUYER" &&
                Number(quote.receivedQuantity ?? 0) === 0 &&
                ["REQUESTED", "QUOTED"].includes(quote.status) &&
                button(
                  quote.orderRecordedAt
                    ? "Sipariş kaydını iptal et"
                    : "Teklif talebini iptal et",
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
                    setMessage("Teklif talebi iptal edildi.");
                  },
                )}
              {quoteSide === "SUPPLIER" && quote.status === "REQUESTED" && (
                <>
                  {field(
                    `Teklif birim fiyatı (${units[quote.unit]})`,
                    replyPrice,
                    setReplyPrice,
                    30,
                  )}
                  {field(
                    "Teklif para birimi",
                    replyCurrency,
                    setReplyCurrency,
                    3,
                  )}
                  {field("Alıcıya yanıt notu", replyNote, setReplyNote)}
                  {button("Fiyat teklifini kaydet", async () => {
                    const price = replyPrice.trim().replace(",", ".");
                    if (
                      !/^\d{1,10}(?:\.\d{1,2})?$/.test(price) ||
                      !/^[A-Z]{3}$/.test(replyCurrency.trim())
                    ) {
                      setMessage(
                        "Birim fiyat ve üç harfli para birimini kontrol et.",
                      );
                      return;
                    }
                    const receipt = await api.request<B2BQuote>(
                      `${base}/quotes/${quote.id}/reply`,
                      "POST",
                      {
                        expectedRevision: quote.revision,
                        action: "QUOTE",
                        unitPrice: price,
                        currency: replyCurrency.trim(),
                        note: replyNote.trim(),
                      },
                    );
                    verifyB2BQuoteReceipt(receipt, businessId, "SUPPLIER", {
                      id: quote.id,
                      revision: quote.revision + 1,
                      status: "QUOTED",
                    });
                    showReceipt(receipt, "SUPPLIER");
                    setMessage("Fiyat yanıtı kaydedildi.");
                  })}
                  {button("Teklif talebini reddet", async () => {
                    const receipt = await api.request<B2BQuote>(
                      `${base}/quotes/${quote.id}/reply`,
                      "POST",
                      {
                        expectedRevision: quote.revision,
                        action: "DECLINE",
                        note: replyNote.trim(),
                      },
                    );
                    verifyB2BQuoteReceipt(receipt, businessId, "SUPPLIER", {
                      id: quote.id,
                      revision: quote.revision + 1,
                      status: "DECLINED",
                    });
                    showReceipt(receipt, "SUPPLIER");
                    setMessage("Talep reddedildi.");
                  })}
                </>
              )}
            </View>
          )}
          {visibleB2BRecords(quotes, ordersOnly).map((q, i) => (
            <Pressable
              key={q.id}
              accessibilityRole="button"
              accessibilityLabel={`${i + 1}. ${q.productName} · ${b2bQuoteVariantLabel(q)} talebini aç`}
              aria-pressed={quote?.id === q.id}
              disabled={busy}
              style={[styles.card, quote?.id === q.id && styles.selected]}
              onPress={() => {
                setQuote(q);
                onShowDetails();
                setReplyPrice("");
                setReplyCurrency("");
                setReplyNote("");
              }}
            >
              <Text style={styles.heading}>
                {q.orderRecordedAt ? "Sipariş · " : ""}
                {q.productName}
              </Text>
              <Text style={styles.body}>{b2bQuoteVariantLabel(q)}</Text>
              <Text style={styles.body}>
                {q.buyer.name} → {q.supplier.name}
              </Text>
              <Text style={styles.body}>
                {q.quantity} {units[q.unit]} · {statusNames[q.status]}
              </Text>
            </Pressable>
          ))}
          {!!quoteCursor &&
            button(
              ordersOnly
                ? "Daha eski kayıtları tara"
                : "Diğer teklif taleplerini yükle",
              () => loadQuotes(quoteSide, true),
            )}
        </View>
      )}
      {section === "profile" && (
        <View style={styles.card}>
          <Text style={styles.heading}>Tedarikçi profilim</Text>
          <Pressable
            accessibilityRole="button"
            disabled={busy}
            style={[styles.button, busy && styles.disabled]}
            onPress={onOpenInventory}
          >
            <Text style={styles.action}>Ürün ve stok yönetimini aç</Text>
          </Pressable>
          {button("Tedarikçi profilimi yükle", async () => {
            const p = await api.request<SupplierProfile | null>(
              `${base}/profile`,
            );
            setProfile(p);
            setKind(p?.kind ?? null);
            setDescription(p?.description ?? "");
            setListed(p?.isListed ?? false);
            setProfileLoaded(true);
          })}
          {profileLoaded && (
            <>
              <Text style={styles.body}>
                Firma türü işletme beyanıdır. İşletme doğrulaması ayrıca
                değerlendirilir. Listeleme için işletme profilinin açık ve aktif
                olması gerekir.
              </Text>
              {(Object.entries(kinds) as [SupplierKind, string][]).map(
                ([value, label]) => (
                  <View key={value}>
                    {button(
                      `${label}${kind === value ? " · Seçili" : ""}`,
                      async () => setKind(value),
                    )}
                  </View>
                ),
              )}
              {field(
                "Tedarikçi profil açıklaması",
                description,
                setDescription,
                2000,
              )}
              {button(
                listed ? "Listede göster: Evet" : "Listede göster: Hayır",
                async () => setListed(!listed),
              )}
              {button("Tedarikçi profilini kaydet", async () => {
                if (!kind) {
                  setMessage("Firma türünü seç.");
                  return;
                }
                await api.request(`${base}/profile`, "PATCH", {
                  kind,
                  description: description.trim(),
                  isListed: listed,
                  ...(profile ? { expectedRevision: profile.revision } : {}),
                });
                const p = await api.request<SupplierProfile>(`${base}/profile`);
                setProfile(p);
                setMessage(
                  "Tedarikçi profili kaydedildi. B2B ürün görünürlüğünü ürün ve stok ekranından yönetebilirsin.",
                );
              })}
            </>
          )}
        </View>
      )}
    </View>
  );
}
const useStyles = createThemedStyles((palette) =>
  StyleSheet.create({
    panel: { gap: 16 },
    sections: { flexDirection: "row", flexWrap: "wrap", gap: 8 },
    sectionTile: {
      flex: 1,
      minWidth: 70,
      minHeight: 78,
      padding: 10,
      gap: 7,
      alignItems: "center",
      justifyContent: "center",
      backgroundColor: palette.field,
      borderColor: palette.border,
      borderWidth: 1,
      borderRadius: 16,
    },
    filter: {
      flex: 1,
      minHeight: 48,
      padding: 8,
      justifyContent: "center",
      borderColor: palette.border,
      borderWidth: 1,
      borderRadius: 12,
      backgroundColor: palette.raised,
    },
    tileLabel: {
      color: palette.text,
      fontSize: 13,
      fontWeight: "600",
      textAlign: "center",
    },
    identity: { flexDirection: "row", alignItems: "center", gap: 12 },
    identityText: { flex: 1, minWidth: 0 },
    symbol: {
      width: 48,
      height: 48,
      borderRadius: 14,
      backgroundColor: palette.raised,
      alignItems: "center",
      justifyContent: "center",
    },
    title: { color: palette.text, fontSize: 25, fontWeight: "600" },
    heading: {
      color: palette.text,
      fontSize: 17,
      fontWeight: "600",
      lineHeight: 25,
    },
    body: { color: palette.muted, fontSize: 13, lineHeight: 22 },
    price: {
      color: palette.lavender,
      fontSize: 16,
      fontWeight: "600",
      lineHeight: 25,
    },
    card: {
      padding: 16,
      borderRadius: 18,
      borderWidth: 1,
      borderColor: palette.border,
      backgroundColor: palette.field,
      gap: 12,
    },
    selected: { borderColor: palette.lavender },
    button: {
      backgroundColor: palette.primary,
      padding: 14,
      borderRadius: 14,
      minHeight: 48,
    },
    action: {
      color: "#fff",
      textAlign: "center",
      fontSize: 14,
      lineHeight: 21,
    },
    input: {
      backgroundColor: palette.surface,
      color: palette.text,
      borderColor: palette.border,
      borderWidth: 1,
      borderRadius: 14,
      padding: 14,
      minHeight: 50,
    },
    disabled: { opacity: 0.5 },
  }),
);
