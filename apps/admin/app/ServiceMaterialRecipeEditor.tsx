"use client";
import { useState } from "react";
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

type Product = Awaited<
  ReturnType<typeof businessInventory.readProducts>
>["items"][number];
const units = { G: "g", ML: "ml", UNIT: "adet" } as const;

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
  const [saved, setSaved] = useState<MaterialRecipe>();
  const [items, setItems] = useState<MaterialRecipeLine[]>([]);
  const [products, setProducts] = useState<Product[] | null>(null);
  const [cursor, setCursor] = useState<string | null>(null);
  const [query, setQuery] = useState("");
  const [notice, setNotice] = useState("");
  const [needsReload, setNeedsReload] = useState(false);
  const dirty =
    !!saved && JSON.stringify(items) !== JSON.stringify(saved.items);
  const valid = items.every(
    (item) =>
      item.variantAvailable && validMaterialQuantity(item.quantity, item.unit),
  );
  const button = (
    label: string,
    action: () => Promise<void>,
    disabled = false,
    key = label,
  ) => (
    <button
      type="button"
      key={key}
      disabled={busy || disabled}
      onClick={() => void run(action)}
    >
      {label}
    </button>
  );
  async function load() {
    const next = await readMaterialRecipe(api, businessId, serviceId);
    setSaved(next);
    setItems(next.items);
    setNotice("");
    setNeedsReload(false);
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
              (item) => !old.some((prior) => prior.id === item.id),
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
      setNotice("Ortalama sarf reçetesi kaydedildi. Stok değişmedi.");
    } catch (error) {
      if (error instanceof ApiError && error.status === 401) throw error;
      setNeedsReload(true);
      setNotice(
        "Kayıt doğrulanamadı. Tekrar kaydetmeden önce güncel reçeteyi yükleyin. Taslak korunuyor.",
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
    <section aria-label="Ortalama sarf reçetesi">
      <h4>Ortalama sarf reçetesi</h4>
      <p>
        Hizmet başına öneri. Adisyonda gerçek tüketim düzenlenir; reçete stok
        düşürmez.
      </p>
      {!!notice && <p role="status">{notice}</p>}
      {dirty && <p>Hizmet değiştirmeden önce taslağı kaydedin.</p>}
      {!items.length && <p>Henüz ürün eklenmemiş.</p>}
      {items.map((item) => (
        <fieldset key={item.productId}>
          <legend>{item.productName}</legend>
          <p>{productVariantLabel(item)}</p>
          {!item.variantAvailable && (
            <p role="alert">
              Ürün varyantı değişti veya arşivlendi. Kaldırıp güncel ürünü
              seçin.
            </p>
          )}
          <label>
            Ortalama miktar ({units[item.unit]}){" "}
            <input
              aria-label={`${materialProductLabel(item)} ortalama miktarı`}
              inputMode={item.unit === "UNIT" ? "numeric" : "decimal"}
              maxLength={16}
              disabled={busy || needsReload}
              value={item.quantity}
              onChange={(event) =>
                setItems((old) =>
                  old.map((row) =>
                    row.productId === item.productId
                      ? { ...row, quantity: event.target.value }
                      : row,
                  ),
                )
              }
            />
          </label>
          {button(
            `${item.productName} reçeteden çıkar`,
            async () =>
              setItems((old) =>
                old.filter((row) => row.productId !== item.productId),
              ),
            needsReload,
          )}
        </fieldset>
      ))}
      {products === null ? (
        button(
          "+ Ürün ekle",
          () => loadProducts(),
          needsReload || items.length >= 50,
        )
      ) : (
        <fieldset>
          <legend>Ürün seçimi</legend>
          <label>
            Yüklenen ürünlerde ara{" "}
            <input
              value={query}
              disabled={busy || needsReload}
              onChange={(event) => setQuery(event.target.value)}
              maxLength={80}
            />
          </label>
          {!matching.length && (
            <p>Yüklenen sayfalarda eşleşen aktif ürün yok.</p>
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
        </fieldset>
      )}
      {dirty && !valid && (
        <p>Her geçerli ürüne pozitif miktar girin. Adet kesirli olamaz.</p>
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
    </section>
  );
}
