import { materialLabel } from "./material-label";
import { deviceBarcodeDecoder } from "./device-barcode";
import { captureLocalProductBarcode } from "./local-product-barcode";
import { useEffect, useRef, useState } from "react";
import { Alert, Pressable, StyleSheet, TextInput, View } from "react-native";
import {
  ApiError,
  readMaterialProducts,
  readMaterialBarcode,
  retailBarcode,
  validMaterialQuantity,
  validMaterialDraft,
  appendMaterialSuggestions,
  readMaterialSuggestions,
  type MaterialProduct,
  readAppointmentFormulas,
  readFormulaDraft,
  type CustomerFormulaPage,
  readAppointmentMaterials,
  readMaterialContext,
  materialTotal,
  recordAppointmentMaterials,
  previewAppointmentMaterials,
  materialPreviewMatchesProduct,
  sameMaterialIdentity,
  formatMinorUnits,
  type AppointmentConsumption,
  type AppointmentConsumptionInput,
  type MvpApiClient,
  type InventoryUnit,
} from "@beauty-platform/types";
import { AppText as Text, createThemedStyles, useOrzellPalette } from "./ui";
import { unitLabel } from "./ProductInventory";
import { MaterialCorrectionPanel } from "./MaterialCorrectionPanel";

type CatalogProduct = MaterialProduct;
type DraftLine = {
  serviceId?: string;
  product: CatalogProduct;
  quantity: string;
};
export function AppointmentMaterials({
  onRestock,
  operator = false,
  canCorrect = false,
  onDraftChange,
  api,
  businessId,
  appointmentId,
  busy,
  run,
}: {
  api: MvpApiClient;
  businessId: string;
  appointmentId: string;
  onRestock?: (query: string, unit: InventoryUnit) => void;
  operator?: boolean;
  canCorrect?: boolean;
  onDraftChange?: (blocked: boolean) => void;
  busy: boolean;
  run: (action: () => Promise<void>) => Promise<void>;
}) {
  const styles = useStyles();
  const palette = useOrzellPalette();
  const [loaded, setLoaded] = useState(false);
  const [services, setServices] = useState<
    Awaited<ReturnType<typeof readMaterialContext>>["services"]
  >([]);
  const [choice, setChoice] = useState("");
  const active = services.find((x) => x.serviceId === choice) ?? services[0];
  const label = (id?: string) =>
    services.find((x) => x.serviceId === id)?.serviceName;
  const [receipt, setReceipt] = useState<AppointmentConsumption | null>(null);
  const [products, setProducts] = useState<CatalogProduct[]>([]);
  const [query, setQuery] = useState("");
  const appliedQuery = useRef("");
  const lookupEpoch = useRef(0);
  useEffect(
    () => () => {
      lookupEpoch.current++;
    },
    [api, businessId, appointmentId, operator],
  );
  const [cursor, setCursor] = useState<string | null>(null);
  const [selected, setSelected] = useState<CatalogProduct | null>(null);
  const [quantity, setQuantity] = useState("");
  const [lines, setLines] = useState<DraftLine[]>([]);
  const [formulas, setFormulas] = useState<CustomerFormulaPage>();
  const availableFormulaServices = new Set(
    services
      .filter(
        (service) =>
          !lines.some(
            (line) => !line.serviceId || line.serviceId === service.serviceId,
          ),
      )
      .map((service) => service.serviceId),
  );
  const visibleFormulaVisits = (formulas?.items ?? [])
    .map((visit) => ({
      ...visit,
      services: visit.services.filter((group) =>
        availableFormulaServices.has(group.serviceId),
      ),
    }))
    .filter((visit) => visit.services.length > 0);
  const total = (id: string, extra = "") =>
    materialTotal([
      ...lines.filter((x) => x.product.id === id).map((x) => x.quantity),
      extra,
    ]);
  const [reason, setReason] = useState("");
  const [review, setReview] = useState(false);
  const [preview, setPreview] =
    useState<Awaited<ReturnType<typeof previewAppointmentMaterials>>>();
  const previewCost =
    preview?.costPreview?.status === "AVAILABLE"
      ? preview.costPreview
      : undefined;
  const [pending, setPending] = useState<AppointmentConsumptionInput | null>(
    null,
  );
  const [message, setMessage] = useState("");
  const [correctionPending, setCorrectionPending] = useState(false);
  const draftBlocked =
    correctionPending ||
    (!receipt && (lines.length > 0 || pending !== null || selected !== null));
  useEffect(() => {
    onDraftChange?.(draftBlocked);
    return () => onDraftChange?.(false);
  }, [draftBlocked, onDraftChange]);
  const button = (
    label: string,
    action: () => Promise<void>,
    secondary = false,
  ) => (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      disabled={busy}
      onPress={() => void run(action)}
      style={[
        styles.button,
        secondary && styles.secondaryButton,
        busy && styles.disabled,
      ]}
    >
      <Text style={[styles.buttonText, secondary && styles.secondaryText]}>
        {label}
      </Text>
    </Pressable>
  );
  async function read() {
    setLoaded(false);
    const { consumption: result, services: options } =
      await readMaterialContext(api, businessId, appointmentId, operator);
    setServices(options);
    setReceipt(result);
    setLoaded(true);
    if (result) {
      setPending(null);
      setLines([]);
      setReview(false);
      setMessage("Randevunun kayıtlı sarfı yüklendi.");
    } else if (pending)
      setMessage(
        "Henüz kayıt görünmüyor. Aynı listeyle yeniden kontrol edebilir veya tekrar gönderebilirsin.",
      );
    else if (!products.length) await loadProducts();
  }
  async function loadProducts(more = false, scanned?: string) {
    if (more && !cursor) return;
    const search = more ? appliedQuery.current : (scanned ?? query).trim();
    const barcode = !more ? retailBarcode(search) : undefined;
    const epoch = ++lookupEpoch.current;
    const result = barcode
      ? await readMaterialBarcode(
          api,
          businessId,
          appointmentId,
          barcode,
          operator,
        )
      : await readMaterialProducts(
          api,
          businessId,
          appointmentId,
          more ? (cursor ?? undefined) : undefined,
          search,
          operator,
        );
    if (epoch !== lookupEpoch.current) return;
    appliedQuery.current = search;
    // A fresh page supersedes the balance of every draft line it contains.
    setLines((old) =>
      old.map((line) => {
        const updated = result.items.find(
          (product) => product.id === line.product.id,
        );
        return updated && sameMaterialIdentity(updated, line.product)
          ? { ...line, product: updated }
          : line;
      }),
    );
    setProducts((old) =>
      more
        ? [
            ...old,
            ...result.items.filter(
              (item) => !old.some((p) => p.id === item.id),
            ),
          ]
        : result.items,
    );
    setCursor(result.nextCursor);
    const matched = barcode ? result.items[0] : undefined;
    setSelected(matched && Number(matched.stockQuantity) > 0 ? matched : null);
    setQuantity("");
    if (barcode)
      setMessage(
        !matched
          ? "Bu işletmede bu barkoda sahip aktif sarf ürünü yok."
          : Number(matched.stockQuantity) === 0
            ? "Barkod bulundu ancak ürünün mevcut stoğu sıfır."
            : "",
      );
  }
  async function scanMaterial() {
    if (!deviceBarcodeDecoder || selected) return;
    const epoch = ++lookupEpoch.current;
    let code: string | undefined;
    try {
      code = await captureLocalProductBarcode(
        deviceBarcodeDecoder,
        () => epoch === lookupEpoch.current,
      );
    } catch (error) {
      if (epoch === lookupEpoch.current) {
        const safe = [
          "Kamera izni kapalı. Cihaz ayarlarından izin ver veya ürün kodunu yaz.",
          "Kamera izni verilmedi. Ürün kodunu elle girebilirsin.",
          "Barkod fotoğrafı okunamadı.",
          "Barkod okunamadı. Tek barkodla tekrar dene veya kodu yaz.",
          "Geçerli EAN veya UPC barkodu bulunamadı. Kodu elle girebilirsin.",
        ];
        setMessage(
          error instanceof Error && safe.includes(error.message)
            ? error.message
            : "Barkod okunamadı. Kodu elle yazabilirsin.",
        );
      }
      return;
    }
    if (code && epoch === lookupEpoch.current) {
      setQuery(code);
      await loadProducts(false, code);
    }
  }
  async function loadFormulas(more = false) {
    if (more && !formulas?.nextCursor) return;
    const result = await readAppointmentFormulas(
      api,
      businessId,
      appointmentId,
      operator,
      more ? (formulas?.nextCursor ?? undefined) : undefined,
    );
    setFormulas((old) =>
      more && old
        ? {
            ...result,
            items: [
              ...old.items,
              ...result.items.filter(
                (visit) =>
                  !old.items.some(
                    (row) => row.appointmentId === visit.appointmentId,
                  ),
              ),
            ],
          }
        : result,
    );
  }
  async function copyFormula(sourceId: string, serviceId: string) {
    if (
      review ||
      selected ||
      pending ||
      receipt ||
      !availableFormulaServices.has(serviceId)
    )
      return;
    const draft = await readFormulaDraft(
      api,
      businessId,
      appointmentId,
      sourceId,
      serviceId,
      operator,
    );
    const combined = appendMaterialSuggestions(
      lines,
      draft,
      businessId,
      serviceId,
    );
    if (!combined) {
      setMessage(
        "Formül eklenmedi. Hizmetin mevcut satırlarını, ürün varyantlarını ve 50 satır sınırını kontrol et.",
      );
      return;
    }
    setLines(combined);
    setChoice(serviceId);
    setSelected(null);
    setQuantity("");
    setMessage(
      "Formül önerisi taslağa eklendi. Diğer hizmetlerin sarfları korundu. Gerçek miktarları kontrol edip düzenle; henüz stok hareketi yok.",
    );
  }
  async function copyServiceRecipe(serviceId: string) {
    if (
      review ||
      pending ||
      receipt ||
      selected ||
      !availableFormulaServices.has(serviceId)
    )
      return;
    const suggestions = await readMaterialSuggestions(
      api,
      businessId,
      appointmentId,
      serviceId,
      operator,
    );
    if (!suggestions.length) {
      setMessage("Bu hizmet için henüz ortalama sarf reçetesi tanımlanmamış.");
      return;
    }
    const combined = appendMaterialSuggestions(
      lines,
      suggestions,
      businessId,
      serviceId,
    );
    if (!combined) {
      setMessage(
        "Sarf önerisi eklenmedi. Mevcut ürünleri, birimleri ve 50 satır sınırını kontrol et.",
      );
      return;
    }
    setLines(combined);
    setChoice(serviceId);
    setMessage(
      "Ortalama sarf önerisi eklendi. Gerçekte kullanılan miktarları düzenle; stok yalnız onayda düşer.",
    );
  }
  const submitting = useRef(false);
  async function submit(payload: AppointmentConsumptionInput) {
    if (submitting.current) return;
    submitting.current = true;
    setPending(payload);
    try {
      const result = await recordAppointmentMaterials(
        api,
        businessId,
        appointmentId,
        payload,
        operator,
      );
      setReceipt(result);
      setPending(null);
      setLines([]);
      setReview(false);
      setReason("");
      setMessage(
        result.noMaterials
          ? "Bu hizmette ürün kullanılmadığı kaydedildi."
          : "Sarf kaydedildi ve tüm ürünlerin stoğu birlikte güncellendi.",
      );
    } catch (error) {
      if (error instanceof ApiError && error.status === 401) throw error;
      if (
        error instanceof ApiError &&
        [400, 403, 404, 409].includes(error.status)
      ) {
        // A definite rejection permits editing only after a successful read
        // establishes that no earlier request already committed this receipt.
        const result = await readAppointmentMaterials(
          api,
          businessId,
          appointmentId,
          operator,
        );
        setReceipt(result);
        setPending(null);
        setReview(false);
        setMessage(
          result
            ? "Bu randevunun sarfı daha önce kaydedilmiş. Kayıtlı liste gösteriliyor."
            : "Sarf kaydedilmedi. Güncel stokları yükleyip ürün, miktar ve randevu durumunu kontrol et.",
        );
        return;
      }
      // A lost response may hide a committed receipt. Never replay the write.
      try {
        const saved = await readAppointmentMaterials(
          api,
          businessId,
          appointmentId,
          operator,
        );
        if (saved) {
          setReceipt(saved);
          setPending(null);
          setLines([]);
          setReview(false);
          setReason("");
          setMessage(
            "Randevunun kayıtlı sarf fişi bulundu. Tekrar göndermeden listedeki ürün ve miktarları kontrol et.",
          );
          return;
        }
      } catch (lookupError) {
        if (lookupError instanceof ApiError && lookupError.status === 401)
          throw lookupError;
      }
      setMessage(
        "Kayıt sonucu doğrulanamadı. Liste korundu; kayıt durumunu kontrol et veya aynı listeyi tekrar gönder.",
      );
    } finally {
      submitting.current = false;
    }
  }
  return (
    <View style={styles.panel}>
      <Text style={styles.heading}>Randevuda kullanılan ürünler</Text>
      {!review && (
        <Text style={styles.body}>Stok yalnız onayda güncellenir.</Text>
      )}
      {!!message && (
        <Text accessibilityRole="alert" style={styles.body}>
          {message}
        </Text>
      )}
      {(!review || pending !== null) &&
        button(
          loaded
            ? "Randevu sarf kaydını yenile"
            : "Sarf ve stok seçeneklerini aç",
          read,
          loaded,
        )}
      {loaded && receipt && (
        <View style={styles.card}>
          <Text style={styles.heading}>
            {receipt.correctionRevision
              ? "Düzeltilmiş sarf · " + receipt.correctionRevision
              : "Kayıtlı sarf"}
          </Text>
          <Text style={styles.body}>
            {receipt.serviceName} ·{" "}
            {new Date(receipt.createdAt).toLocaleString("tr-TR")}
          </Text>
          {receipt.items.map((item) => (
            <Text
              key={(item.serviceId ?? "") + ":" + item.productId}
              style={styles.body}
            >
              {item.serviceName ? item.serviceName + " · " : ""}
              {item.productName} · {item.brand ? item.brand + " · " : ""}
              {item.colorCode ? item.colorCode + " · " : ""}
              {item.sku} · −{item.quantity} {unitLabel[item.unit]} · İşlem
              sonrası: {item.quantityAfter}
            </Text>
          ))}
          {onRestock &&
            receipt.items.map((item) => {
              const product = products.find((x) => x.id === item.productId);
              if (
                !product ||
                product.lowStockThreshold === undefined ||
                Number(item.quantityAfter) > Number(product.lowStockThreshold)
              )
                return null;
              return (
                <View key={(item.serviceId ?? "") + ":" + item.productId}>
                  <Text style={styles.body}>
                    Sarf sonrası kritik stok · {item.quantityAfter}{" "}
                    {unitLabel[item.unit]}
                  </Text>
                  {button(item.productName + " için tedarikçi bul", async () =>
                    onRestock(item.productName, item.unit),
                  )}
                </View>
              );
            })}
          <Text style={styles.body}>{receipt.reason}</Text>
          {!operator &&
            canCorrect &&
            (!receipt.noMaterials ||
              receipt.correctionRevision !== undefined) && (
              <MaterialCorrectionPanel
                key={appointmentId}
                api={api}
                businessId={businessId}
                appointmentId={appointmentId}
                busy={busy}
                run={run}
                onUpdated={async () => {
                  const current = await readAppointmentMaterials(
                    api,
                    businessId,
                    appointmentId,
                    false,
                  );
                  if (!current) throw new Error("Güncel sarf kaydı okunamadı.");
                  setReceipt(current);
                }}
                onPendingChange={setCorrectionPending}
              />
            )}
        </View>
      )}
      {loaded && !receipt && pending && (
        <View style={styles.card}>
          <Text style={styles.body}>
            Sonuç doğrulanana kadar gönderilen liste korunur.
          </Text>
          {pending.items.map((item) => (
            <Text
              key={(item.serviceId ?? "") + ":" + item.productId}
              style={styles.body}
            >
              {item.serviceId ? label(item.serviceId) + " · " : ""}
              {lines.find((line) => line.product.id === item.productId)?.product
                .name ?? item.productId}{" "}
              · {item.quantity}
            </Text>
          ))}
          {button("Aynı sarf listesini tekrar gönder", () => submit(pending))}
        </View>
      )}
      {loaded && !receipt && !pending && (
        <>
          {!review &&
            button("Sarf ürünlerini yenile", () => loadProducts(), true)}
          {!review &&
            !lines.length &&
            button("Ürün kullanılmadı", async () => {
              Alert.alert(
                "Ürün kullanılmadı",
                "Bu hizmeti sarf olmadan kaydetmek istiyor musun?",
                [
                  { text: "Vazgeç", style: "cancel" },
                  {
                    text: "Onayla",
                    onPress: () =>
                      void run(() =>
                        submit({
                          noMaterials: true,
                          reason: "Bu hizmette ürün kullanılmadı.",
                          items: [],
                        }),
                      ),
                  },
                ],
              );
            })}
          {!review && (
            <>
              {availableFormulaServices.size > 0 && !selected && (
                <View style={styles.card}>
                  {button("Geçmiş boya formülünü seç", () => loadFormulas())}
                  {formulas && (
                    <>
                      {!visibleFormulaVisits.length && (
                        <Text style={styles.body}>
                          Bu sayfada eşleşen onaylı formül bulunamadı.
                        </Text>
                      )}
                      {visibleFormulaVisits.map((visit) => (
                        <View key={visit.appointmentId} style={styles.card}>
                          <Text style={styles.body}>
                            {new Date(visit.startsAt).toLocaleString("tr-TR")}{" "}
                            {visit.staffName ? " · " + visit.staffName : ""}
                          </Text>
                          {visit.services.map((group) => (
                            <View key={group.serviceId} style={styles.line}>
                              <Text style={styles.heading}>
                                {group.serviceName}
                              </Text>
                              {group.items.map((line) => (
                                <Text key={line.productId} style={styles.body}>
                                  {[
                                    line.brand,
                                    line.productName,
                                    line.colorCode,
                                    line.sku,
                                  ]
                                    .filter(Boolean)
                                    .join(" · ")}{" "}
                                  · {line.quantity} {unitLabel[line.unit]}
                                </Text>
                              ))}
                              {button(
                                group.serviceName + " formülünü taslağa al",
                                () =>
                                  copyFormula(
                                    visit.appointmentId,
                                    group.serviceId,
                                  ),
                              )}
                            </View>
                          ))}
                        </View>
                      ))}
                      {!!formulas.nextCursor &&
                        button("Daha eski formüller", () => loadFormulas(true))}
                    </>
                  )}
                </View>
              )}
              {services.length > 1 && (
                <>
                  <Text style={styles.heading}>Sarf hangi hizmete ait?</Text>
                  {services.map((x) => (
                    <Pressable
                      accessibilityRole="button"
                      accessibilityState={{
                        selected: active?.serviceId === x.serviceId,
                      }}
                      style={[
                        styles.card,
                        active?.serviceId === x.serviceId && styles.selected,
                      ]}
                      key={x.serviceId}
                      disabled={busy}
                      onPress={() => setChoice(x.serviceId)}
                    >
                      <Text style={styles.body}>
                        {active?.serviceId === x.serviceId ? "✓ " : ""}
                        {x.serviceName}
                      </Text>
                    </Pressable>
                  ))}
                </>
              )}
              {active &&
                !selected &&
                availableFormulaServices.has(active.serviceId) &&
                button("Ortalama sarfları taslağa al", () =>
                  copyServiceRecipe(active.serviceId),
                )}
              <TextInput
                accessibilityLabel="Sarf ürünü, marka, model, seri, uzunluk veya renk kodu ara"
                placeholder="Ürün, model, seri veya stok kodu"
                placeholderTextColor={palette.muted}
                style={styles.input}
                value={query}
                maxLength={80}
                editable={!busy}
                onChangeText={setQuery}
                onSubmitEditing={() => void run(() => loadProducts())}
              />
              {button("Sarf ürünlerini ara", () => loadProducts())}
              {deviceBarcodeDecoder &&
                !selected &&
                button("Kamerayla sarf barkodu bul", scanMaterial, true)}
              {!products.length && (
                <Text style={styles.body}>
                  Bu aramada aktif ürün bulunamadı.
                </Text>
              )}
              {products.map((product) => (
                <View key={product.id} style={styles.line}>
                  <Pressable
                    accessibilityRole="button"
                    accessibilityLabel={`${materialLabel(product)} · stok ${product.stockQuantity} ${unitLabel[product.unit]} · sarf olarak seç`}
                    accessibilityState={{
                      selected: selected?.id === product.id,
                      disabled: busy || Number(product.stockQuantity) === 0,
                    }}
                    disabled={busy || Number(product.stockQuantity) === 0}
                    style={[
                      styles.card,
                      selected?.id === product.id && styles.selected,
                      Number(product.stockQuantity) === 0 && styles.disabled,
                    ]}
                    onPress={() => {
                      setSelected(product);
                      setQuantity("");
                    }}
                  >
                    <Text style={styles.body}>
                      {materialLabel(product)} · Stok: {product.stockQuantity}{" "}
                      {unitLabel[product.unit]}
                    </Text>
                  </Pressable>
                  {selected?.id === product.id && (
                    <>
                      <TextInput
                        accessibilityLabel={`${materialLabel(selected)} kullanılan sarf miktarı, ${unitLabel[selected.unit]}`}
                        placeholder={`Kullanılan miktar (${unitLabel[selected.unit]})`}
                        placeholderTextColor={palette.muted}
                        style={styles.input}
                        value={quantity}
                        editable={!busy}
                        maxLength={16}
                        onChangeText={setQuantity}
                        keyboardType={
                          selected.unit === "UNIT"
                            ? "number-pad"
                            : "decimal-pad"
                        }
                      />
                      {button("Ürün seçimini iptal et", async () => {
                        setSelected(null);
                        setQuantity("");
                      })}
                      {button("Sarf listesine ekle", async () => {
                        const amount = validMaterialQuantity(
                          quantity,
                          selected.unit,
                        );
                        if (
                          !amount ||
                          !total(selected.id, amount) ||
                          Number(total(selected.id, amount)) >
                            Number(selected.stockQuantity)
                        ) {
                          setMessage(
                            "Stok miktarını aşmayan pozitif miktar gir. Adet için tam sayı kullan.",
                          );
                          return;
                        }
                        if (
                          lines.some(
                            (line) =>
                              line.product.id === selected.id &&
                              line.serviceId === active?.serviceId,
                          ) ||
                          lines.length >= 50
                        ) {
                          setMessage(
                            "Aynı hizmete bir ürünü yalnız bir kez ekle. Sınır 50 satır.",
                          );
                          return;
                        }
                        setLines((old) => [
                          ...old,
                          {
                            product: selected,
                            quantity: amount,
                            ...(active ? { serviceId: active.serviceId } : {}),
                          },
                        ]);
                        setSelected(null);
                        setQuantity("");
                        setMessage("");
                      })}
                    </>
                  )}
                </View>
              ))}
              {!!cursor &&
                button("Diğer sarf ürünlerini yükle", () => loadProducts(true))}
            </>
          )}
          {!!lines.length && (
            <View style={styles.card}>
              <Text style={styles.heading}>
                {lines.length} ürün sarf listesinde
              </Text>
              {lines.map((line) => (
                <View
                  key={(line.serviceId ?? "") + ":" + line.product.id}
                  style={styles.line}
                >
                  <Text style={styles.body}>
                    {line.serviceId ? label(line.serviceId) + " · " : ""}
                    {materialLabel(line.product)} ·{" "}
                    {review
                      ? line.quantity + " " + unitLabel[line.product.unit]
                      : unitLabel[line.product.unit]}
                    {!review &&
                      " · Toplam sarf: " +
                        (total(line.product.id) || "—") +
                        " / " +
                        line.product.stockQuantity +
                        " " +
                        unitLabel[line.product.unit]}
                  </Text>
                  {!review && (
                    <TextInput
                      accessibilityLabel={`${materialLabel(line.product)} ${line.serviceId ? (label(line.serviceId) ?? "") : ""} gerçek sarf miktarı, ${unitLabel[line.product.unit]}`}
                      value={line.quantity}
                      onChangeText={(value) => {
                        setLines((old) =>
                          old.map((item) =>
                            item === line ? { ...item, quantity: value } : item,
                          ),
                        );
                        setMessage("");
                      }}
                      placeholderTextColor={palette.muted}
                      placeholder={unitLabel[line.product.unit]}
                      keyboardType="decimal-pad"
                      editable={!busy}
                      maxLength={16}
                      style={styles.input}
                    />
                  )}
                  {!review &&
                    button(
                      `${materialLabel(line.product)} ${line.serviceId ? label(line.serviceId) : ""} sarf listesinden çıkar`,
                      async () =>
                        setLines((old) => old.filter((item) => item !== line)),
                    )}
                </View>
              ))}
              {review ? (
                <Text style={styles.body}>Açıklama: {reason.trim()}</Text>
              ) : (
                <TextInput
                  accessibilityLabel="Sarf kaydı açıklaması"
                  placeholder="Sarf kaydı açıklaması"
                  placeholderTextColor={palette.muted}
                  style={styles.input}
                  value={reason}
                  editable={!busy && !review}
                  maxLength={200}
                  onChangeText={setReason}
                />
              )}
              {!review ? (
                button("Sarf listesini önizle", async () => {
                  if (!validMaterialDraft(lines)) {
                    setMessage(
                      "Her ürün için geçerli miktarı ve hizmetler arasındaki toplam stok sınırını kontrol et.",
                    );
                    return;
                  }
                  if (!reason.trim()) {
                    setMessage("Kısa bir sarf açıklaması gir.");
                    return;
                  }
                  setPreview(undefined);
                  const response = await previewAppointmentMaterials(
                    api,
                    businessId,
                    appointmentId,
                    {
                      reason: reason.trim(),
                      items: lines.map((line) => ({
                        ...(line.serviceId
                          ? { serviceId: line.serviceId }
                          : {}),
                        productId: line.product.id,
                        quantity: validMaterialQuantity(
                          line.quantity,
                          line.product.unit,
                        )!,
                      })),
                    },
                    operator,
                  );
                  if (
                    response.products.some((product) =>
                      lines.some(
                        (line) =>
                          line.product.id === product.productId &&
                          !materialPreviewMatchesProduct(product, line.product),
                      ),
                    )
                  )
                    throw new Error(
                      "Sarf ürün bilgisi değişti; stokları yenile.",
                    );
                  setPreview(response);
                  setReview(true);
                  setMessage("");
                })
              ) : (
                <>
                  {preview && (
                    <View style={styles.card}>
                      <Text style={styles.heading}>Onay sonrası stok</Text>
                      {preview.products.map((product) => {
                        const cost = previewCost?.products.find(
                          (item) => item.productId === product.productId,
                        );
                        return (
                          <View key={product.productId} style={styles.line}>
                            <Text
                              style={[
                                styles.body,
                                { color: palette.text, fontWeight: "600" },
                              ]}
                            >
                              {materialLabel(
                                lines.find(
                                  (line) =>
                                    line.product.id === product.productId,
                                )?.product,
                              )}
                            </Text>
                            <Text style={styles.body}>
                              {product.stockBefore} → {product.stockAfter}{" "}
                              {unitLabel[product.unit]}
                              {cost && previewCost
                                ? " · Maliyet " +
                                  formatMinorUnits(
                                    cost.costMinor,
                                    previewCost.currency,
                                    previewCost.minorUnit,
                                  )
                                : ""}
                            </Text>
                          </View>
                        );
                      })}
                      {previewCost && (
                        <Text style={styles.heading}>
                          Toplam sarf maliyeti{" "}
                          {formatMinorUnits(
                            previewCost.totalMinor,
                            previewCost.currency,
                            previewCost.minorUnit,
                          )}
                        </Text>
                      )}
                      {preview.costPreview?.status === "UNAVAILABLE" && (
                        <Text style={styles.body}>
                          Maliyet kaydı eksik veya para birimi uyumsuz. Toplam
                          gösterilmiyor.
                        </Text>
                      )}
                    </View>
                  )}
                  <Text style={styles.body}>
                    Onayda ürünler birlikte stoktan düşer.
                  </Text>
                  {button("Sarfı onayla ve stoktan düş", async () => {
                    if (!validMaterialDraft(lines)) {
                      setReview(false);
                      setMessage("Güncel stok ve miktarları kontrol et.");
                      return;
                    }
                    if (!preview) return;
                    await submit({
                      ...(preview
                        ? { expectedProducts: preview.expectedProducts }
                        : {}),
                      reason: reason.trim(),
                      items: lines.map((line) => ({
                        ...(line.serviceId
                          ? { serviceId: line.serviceId }
                          : {}),
                        productId: line.product.id,
                        quantity: validMaterialQuantity(
                          line.quantity,
                          line.product.unit,
                        )!,
                      })),
                    });
                  })}
                  {button(
                    "Sarf listesini düzenle",
                    async () => {
                      setReview(false);
                      setPreview(undefined);
                    },
                    true,
                  )}
                </>
              )}
            </View>
          )}
        </>
      )}
    </View>
  );
}
const useStyles = createThemedStyles((palette) =>
  StyleSheet.create({
    panel: { gap: 12, marginTop: 16 },
    heading: {
      color: palette.text,
      fontSize: 17,
      fontWeight: "600",
      lineHeight: 24,
    },
    body: { color: palette.muted, fontSize: 13, lineHeight: 22 },
    card: {
      padding: 14,
      borderWidth: 1,
      borderColor: palette.border,
      borderRadius: 16,
      gap: 10,
      backgroundColor: palette.field,
    },
    selected: { borderColor: palette.lavender },
    line: { gap: 8 },
    button: {
      padding: 14,
      backgroundColor: palette.primary,
      borderRadius: 14,
      minHeight: 48,
      alignItems: "center",
    },
    buttonText: {
      color: "#fff",
      fontSize: 14,
      textAlign: "center",
      fontWeight: "600",
    },
    secondaryButton: {
      backgroundColor: palette.surface,
      borderWidth: 1,
      borderColor: palette.border,
    },
    secondaryText: { color: palette.lavender },
    input: {
      color: palette.text,
      padding: 14,
      borderWidth: 1,
      borderColor: palette.border,
      borderRadius: 14,
      minHeight: 50,
    },
    disabled: { opacity: 0.5 },
  }),
);
