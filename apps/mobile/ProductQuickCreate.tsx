import { useEffect, useRef, useState } from "react";
import { File, Paths } from "expo-file-system";
import { captureProductBarcode } from "./product-barcode";
import { deviceBarcodeDecoder } from "./device-barcode";
import { Pressable, TextInput, View } from "react-native";
import { StudioIcon } from "./StudioIcon";
import { AppText as Text, useOrzellPalette } from "./ui";
import { emptyProductDraft, previewNewProduct } from "./new-product-draft";
import type { NewProductDraft } from "./new-product-draft";

export function ProductQuickCreate({
  busy,
  canWriteCost,
  onConfirm,
}: {
  busy: boolean;
  canWriteCost: boolean;
  onConfirm: (draft: ReturnType<typeof previewNewProduct>) => void;
}) {
  const p = useOrzellPalette();
  const [open, setOpen] = useState(false);
  const [draft, setDraft] = useState(emptyProductDraft);
  const [preview, setPreview] =
    useState<ReturnType<typeof previewNewProduct>>();
  const [error, setError] = useState("");
  const [scanning, setScanning] = useState(false);
  const scanLock = useRef(false);
  const scanEpoch = useRef(0);
  useEffect(
    () => () => {
      scanEpoch.current++;
    },
    [],
  );
  const locked = busy || scanning;
  async function scan() {
    const decode = deviceBarcodeDecoder;
    if (!decode || busy || scanLock.current) return;
    scanLock.current = true;
    const token = ++scanEpoch.current;
    const current = () => token === scanEpoch.current;
    setScanning(true);
    setError("");
    try {
      const picker = await import("expo-image-picker");
      const code = await captureProductBarcode(
        picker,
        decode,
        (uri) => {
          // Delete only the image picker’s newly captured local cache file.
          try {
            const prefix = Paths.cache.uri.replace(/\/$/, "") + "/";
            if (
              uri.startsWith(prefix) &&
              !/(?:\.\.|%2e|%2f|%5c)/i.test(uri.slice(prefix.length))
            ) {
              const file = new File(uri);
              if (file.exists) file.delete();
            }
          } catch {
            /* Temporary cache retention is handled by the OS. */
          }
        },
        current,
      );
      if (current() && code) change("sku", code);
    } catch (e) {
      if (current())
        setError(e instanceof Error ? e.message : "Barkod okunamadı.");
    } finally {
      if (current()) {
        scanLock.current = false;
        setScanning(false);
      }
    }
  }
  function change<K extends keyof NewProductDraft>(
    key: K,
    value: NewProductDraft[K],
  ) {
    setDraft((old) => ({
      ...old,
      [key]: value,
      ...(key === "unit" && value === "UNIT" ? { packageNet: "" } : {}),
    }));
    setPreview(undefined);
    setError("");
  }
  const field = (
    key: Exclude<keyof NewProductDraft, "unit">,
    label: string,
  ) => (
    <View style={{ gap: 4 }}>
      <Text style={{ fontSize: 13, color: p.muted }}>{label}</Text>
      <TextInput
        accessibilityLabel={label}
        value={draft[key]}
        editable={!locked}
        onChangeText={(value) => change(key, value)}
        maxLength={
          key === "name" || key === "brand"
            ? 120
            : key === "sku"
              ? 64
              : key === "modelName" || key === "seriesName"
                ? 80
                : key === "lengthCm"
                  ? 12
                  : 40
        }
        autoCorrect={false}
        style={{
          color: p.text,
          minHeight: 46,
          borderRadius: 12,
          borderWidth: 1,
          borderColor: p.border,
          paddingHorizontal: 12,
          backgroundColor: p.raised,
        }}
      />
    </View>
  );
  const action = (label: string, onPress: () => void) => (
    <Pressable
      accessibilityRole="button"
      disabled={locked}
      accessibilityState={{ disabled: locked }}
      onPress={onPress}
      style={{
        minHeight: 46,
        borderRadius: 12,
        alignItems: "center",
        justifyContent: "center",
        padding: 9,
        backgroundColor: p.primary,
      }}
    >
      <Text style={{ fontWeight: "600", color: "#fff", textAlign: "center" }}>
        {label}
      </Text>
    </Pressable>
  );
  return (
    <View
      style={{
        gap: 10,
        padding: 16,
        borderWidth: 1,
        borderColor: p.border,
        borderRadius: 18,
        backgroundColor: p.field,
      }}
    >
      <Pressable
        accessibilityRole="button"
        accessibilityState={{ expanded: open, disabled: locked }}
        disabled={locked}
        onPress={() => setOpen(!open)}
        style={{
          flexDirection: "row",
          alignItems: "center",
          gap: 8,
          minHeight: 44,
        }}
      >
        <StudioIcon name="plus" size={18} />
        <Text style={{ flex: 1, fontSize: 17, fontWeight: "600" }}>
          Yeni ürün ekle
        </Text>
        <Text style={{ color: p.lavender }}>{open ? "−" : "›"}</Text>
      </Pressable>
      {open && (
        <>
          <Text style={{ color: p.muted }}>
            Ürün önce sıfır stokla, yalnız işletmene özel açılır. Fiziksel
            sayımı ayrı stok hareketiyle gir.
          </Text>
          {field("sku", "Barkod veya ürün kodu")}
          {deviceBarcodeDecoder && (
            <Pressable
              accessibilityRole="button"
              disabled={locked}
              accessibilityState={{ disabled: locked, busy: scanning }}
              onPress={() => void scan()}
              style={{
                minHeight: 44,
                flexDirection: "row",
                alignItems: "center",
                gap: 8,
              }}
            >
              <StudioIcon name="camera" size={18} />
              <Text style={{ color: p.lavender, fontWeight: "600" }}>
                {scanning
                  ? "Barkod okunuyor…"
                  : "iPhone kamerasıyla barkod oku"}
              </Text>
            </Pressable>
          )}
          {field("name", "Ürün adı")}
          {field("brand", "Marka (isteğe bağlı)")}
          {field("modelName", "Model (isteğe bağlı)")}
          {field("seriesName", "Seri (isteğe bağlı)")}
          {field("lengthCm", "Uzunluk (cm, ör. 50-65)")}
          {field("colorCode", "Renk kodu (isteğe bağlı)")}
          <View
            accessibilityRole="radiogroup"
            accessibilityLabel="Stok takip birimi"
            style={{ flexDirection: "row", flexWrap: "wrap", gap: 6 }}
          >
            {(
              [
                ["UNIT", "Adet"],
                ["G", "Gram"],
                ["ML", "Mililitre"],
              ] as const
            ).map(([unit, label]) => (
              <Pressable
                key={unit}
                accessibilityRole="radio"
                accessibilityState={{
                  checked: draft.unit === unit,
                  disabled: locked,
                }}
                disabled={locked}
                onPress={() => change("unit", unit)}
                style={{
                  minHeight: 44,
                  flexGrow: 1,
                  alignItems: "center",
                  justifyContent: "center",
                  paddingHorizontal: 10,
                  borderWidth: 1,
                  borderRadius: 12,
                  borderColor: draft.unit === unit ? p.lavender : p.border,
                  backgroundColor: p.raised,
                }}
              >
                <Text>{label}</Text>
              </Pressable>
            ))}
          </View>
          {draft.unit !== "UNIT" &&
            field("packageNet", "Net paket miktarı (isteğe bağlı)")}
          {field("price", "Satış fiyatı (TL)")}
          {field("threshold", "Kritik stok eşiği")}
          {canWriteCost &&
            field(
              "cost",
              "Seçilen birim başına alış maliyeti (TL, isteğe bağlı)",
            )}
          {!!error && <Text accessibilityRole="alert">{error}</Text>}
          {!preview ? (
            action("Ürünü önizle", () => {
              try {
                setPreview(previewNewProduct(draft, canWriteCost));
                setError("");
              } catch (e) {
                setError(e instanceof Error ? e.message : "Ürünü kontrol et.");
              }
            })
          ) : (
            <>
              <Text style={{ fontWeight: "600" }}>
                {preview.row.name} · {preview.row.sku}
              </Text>
              <Text style={{ color: p.muted }}>
                {preview.row.brand ? preview.row.brand + " · " : ""}
                {preview.row.seriesName ? preview.row.seriesName + " · " : ""}
                {preview.row.modelName ? preview.row.modelName + " · " : ""}
                {preview.row.lengthCm ? preview.row.lengthCm + " cm · " : ""}
                {preview.row.colorCode
                  ? "Renk " + preview.row.colorCode + " · "
                  : ""}
                {preview.row.unit === "UNIT"
                  ? "Adet"
                  : preview.row.unit === "G"
                    ? "Gram"
                    : "Mililitre"}
                {preview.row.packageNetQuantity
                  ? " · Paket neti " + preview.row.packageNetQuantity
                  : ""}
              </Text>
              <Text style={{ color: p.muted }}>
                Satış {preview.row.price} TL · Kritik eşik{" "}
                {preview.row.lowStockThreshold}
                {canWriteCost &&
                  " · Birim alış " +
                    (preview.row.unitCost === undefined
                      ? "belirtilmedi"
                      : preview.row.unitCost + " TL")}
              </Text>
              <Text style={{ color: p.muted }}>
                0 stok · Müşteriye kapalı · Henüz kayıt yok
              </Text>
              {action("Ürünü onayla ve ekle", () => {
                try {
                  onConfirm(previewNewProduct(draft, canWriteCost));
                } catch (e) {
                  setError(
                    e instanceof Error ? e.message : "Ürünü kontrol et.",
                  );
                }
              })}
            </>
          )}
        </>
      )}
    </View>
  );
}
