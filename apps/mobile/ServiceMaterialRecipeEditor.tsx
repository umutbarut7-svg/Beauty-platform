import { useState } from "react";
import { Pressable, TextInput, View } from "react-native";
import {
  ApiError,
  businessInventory,
  materialProductLabel,
  productVariantLabel,
  readMaterialRecipe,
  saveMaterialRecipe,
  validMaterialQuantity,
  type MaterialRecipe,
  type MaterialRecipeLine,
  type MvpApiClient,
} from "@beauty-platform/types";
import { AppText as Text, useOrzellPalette } from "./ui";
import { unitLabel } from "./ProductInventory";

type Product = Awaited<
  ReturnType<typeof businessInventory.readProducts>
>["items"][number];

export function ServiceMaterialRecipeEditor({
  api,
  businessId,
  serviceId,
  busy,
  run,
}: {
  api: MvpApiClient;
  businessId: string;
  serviceId: string;
  busy: boolean;
  run: (action: () => Promise<void>) => Promise<void>;
}) {
  const p = useOrzellPalette();
  const [saved, setSaved] = useState<MaterialRecipe>();
  const [items, setItems] = useState<MaterialRecipeLine[]>([]);
  const [products, setProducts] = useState<Product[] | null>(null);
  const [cursor, setCursor] = useState<string | null>(null);
  const [query, setQuery] = useState("");
  const [notice, setNotice] = useState("");
  const [needsReload, setNeedsReload] = useState(false);
  const dirty =
    !!saved && JSON.stringify(saved.items) !== JSON.stringify(items);
  const valid = items.every(
    (item) =>
      item.variantAvailable && validMaterialQuantity(item.quantity, item.unit),
  );
  const card = {
    padding: 12,
    borderRadius: 14,
    borderWidth: 1,
    borderColor: p.border,
    backgroundColor: p.field,
    gap: 8,
  } as const;
  const input = { ...card, minHeight: 48, color: p.text } as const;
  const muted = { color: p.muted, fontSize: 13 } as const;
  const button = (
    label: string,
    action: () => Promise<void>,
    disabled = false,
    key = label,
  ) => (
    <Pressable
      key={key}
      accessibilityRole="button"
      accessibilityLabel={label}
      disabled={busy || disabled}
      onPress={() => void run(action)}
      style={{
        ...card,
        minHeight: 48,
        justifyContent: "center",
        opacity: busy || disabled ? 0.5 : 1,
      }}
    >
      <Text style={{ color: p.lavender, fontWeight: "600" }}>{label}</Text>
    </Pressable>
  );
  async function load() {
    const recipe = await readMaterialRecipe(api, businessId, serviceId);
    setSaved(recipe);
    setItems(recipe.items);
    setNeedsReload(false);
    setNotice("");
    setProducts(null);
  }
  async function loadProducts(more = false) {
    if (more && !cursor) return;
    const page = await businessInventory.readProducts(
      api,
      businessId,
      more ? (cursor ?? undefined) : undefined,
    );
    setProducts((old) =>
      more && old
        ? [
            ...old,
            ...page.items.filter(
              (item) => !old.some((row) => row.id === item.id),
            ),
          ]
        : page.items,
    );
    setCursor(page.nextCursor);
  }
  async function save() {
    if (!saved || !dirty || !valid || needsReload) return;
    try {
      const next = await saveMaterialRecipe(api, businessId, serviceId, {
        revision: saved.revision,
        items,
      });
      setSaved(next);
      setItems(next.items);
      setProducts(null);
      setNotice("Ortalama sarf reçetesi kaydedildi. Stok miktarı değişmedi.");
    } catch (error) {
      if (error instanceof ApiError && error.status === 401) throw error;
      setNeedsReload(true);
      setNotice(
        "Kayıt doğrulanamadı. Tekrar kaydetmeden önce güncel reçeteyi yükle. Taslak henüz silinmedi.",
      );
    }
  }
  if (!saved) return button("Ortalama sarf reçetesi", load);
  const search = query.trim().toLocaleLowerCase("tr-TR");
  const matching = (products ?? []).filter(
    (product) =>
      product.isActive &&
      !items.some((item) => item.productId === product.id) &&
      (!search ||
        [
          product.name,
          product.sku,
          product.brand,
          product.colorCode,
          product.modelName,
          product.seriesName,
          product.lengthCm,
        ].some((value) => value?.toLocaleLowerCase("tr-TR").includes(search))),
  );
  return (
    <View style={card}>
      <Text style={{ fontWeight: "600", color: p.text }}>
        Ortalama sarf reçetesi
      </Text>
      <Text style={muted}>
        Hizmet başına tahmini miktar. Adisyonda gerçek tüketim düzenlenir;
        reçete kaydı stok düşürmez.
      </Text>
      {!!notice && (
        <Text accessibilityRole="alert" style={muted}>
          {notice}
        </Text>
      )}
      {!items.length && <Text style={muted}>Henüz ürün eklenmemiş.</Text>}
      {dirty && (
        <Text style={muted}>Hizmet değiştirmeden önce taslağı kaydet.</Text>
      )}
      {items.map((item) => (
        <View key={item.productId} style={card}>
          <Text style={{ color: p.text, fontWeight: "600" }}>
            {item.productName}
          </Text>
          <Text style={muted}>
            {productVariantLabel(item) + " · " + unitLabel[item.unit]}
          </Text>
          {!item.variantAvailable && (
            <Text accessibilityRole="alert" style={muted}>
              Varyant değişti veya arşivlendi. Kaldırıp güncel ürünü seç.
            </Text>
          )}
          <TextInput
            accessibilityLabel={`${materialProductLabel(item)} ortalama miktarı`}
            placeholder={`Ortalama miktar (${unitLabel[item.unit]})`}
            placeholderTextColor={p.muted}
            style={input}
            keyboardType="decimal-pad"
            maxLength={16}
            editable={!busy && !needsReload}
            value={item.quantity}
            onChangeText={(quantity) =>
              setItems((old) =>
                old.map((row) =>
                  row.productId === item.productId ? { ...row, quantity } : row,
                ),
              )
            }
          />
          {button(
            `${item.productName} reçeteden çıkar`,
            async () =>
              setItems((old) =>
                old.filter((row) => row.productId !== item.productId),
              ),
            needsReload,
          )}
        </View>
      ))}
      {products === null ? (
        button(
          "+ Ürün ekle",
          () => loadProducts(),
          needsReload || items.length >= 50,
        )
      ) : (
        <View style={card}>
          <TextInput
            accessibilityLabel="Yüklenen ürünlerde marka, model, seri, uzunluk veya renk kodu ara"
            placeholder="Yüklenen ürünlerde ara"
            placeholderTextColor={p.muted}
            value={query}
            onChangeText={setQuery}
            editable={!busy && !needsReload}
            style={input}
          />
          {!matching.length && (
            <Text style={muted}>
              Yüklenen sayfalarda eşleşen aktif ürün yok.
            </Text>
          )}
          {matching.map((product) =>
            button(
              materialProductLabel(product),
              async () => {
                setItems((old) => [
                  ...old,
                  {
                    productId: product.id,
                    productName: product.name,
                    sku: product.sku,
                    brand: product.brand,
                    colorCode: product.colorCode ?? null,
                    ...(product.modelName
                      ? { modelName: product.modelName }
                      : {}),
                    ...(product.seriesName
                      ? { seriesName: product.seriesName }
                      : {}),
                    ...(product.lengthCm ? { lengthCm: product.lengthCm } : {}),
                    unit: product.unit,
                    quantity: "",
                    variantAvailable: true,
                  },
                ]);
                setProducts(null);
                setQuery("");
              },
              needsReload || items.length >= 50,
              product.id,
            ),
          )}
          {!!cursor &&
            button(
              "Diğer ürünleri yükle",
              () => loadProducts(true),
              needsReload,
            )}
          {button("Ürün seçimini kapat", async () => {
            setProducts(null);
            setQuery("");
          })}
        </View>
      )}
      {dirty && !valid && (
        <Text style={muted}>
          Her geçerli ürün için pozitif miktar gir. Adet kesirli olamaz.
        </Text>
      )}
      {button(
        items.length ? "Reçeteyi kaydet" : "Boş reçeteyi kaydet",
        save,
        !dirty || !valid || needsReload,
      )}
      {button(
        dirty ? "Taslağı bırak ve güncel kaydı yükle" : "Reçeteyi yenile",
        load,
      )}
      {button(dirty ? "Kaydetmeden kapat" : "Reçeteyi kapat", async () => {
        setSaved(undefined);
        setItems([]);
        setProducts(null);
        setNotice("");
        setNeedsReload(false);
      })}
    </View>
  );
}
