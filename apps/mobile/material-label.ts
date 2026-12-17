type Identity = {
  brand?: string | null;
  colorCode?: string | null;
  sku: string;
} & ({ name: string } | { productName: string });

export function materialLabel(item: Identity | undefined) {
  if (!item) return "Ürün bilgisi bulunamadı";
  return [
    "name" in item ? item.name : item.productName,
    item.brand,
    item.colorCode,
    item.sku,
  ]
    .filter(Boolean)
    .join(" · ");
}
