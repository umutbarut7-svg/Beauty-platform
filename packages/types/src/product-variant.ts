import type { CatalogProduct } from "./mvp-inventory.js";

export function normalizeProductVariant(input: {
  modelName?: unknown;
  seriesName?: unknown;
  lengthCm?: unknown;
}) {
  const label = (value: unknown) => {
    if (value === undefined) return undefined;
    if (typeof value !== "string" || /[\p{Cc}\p{Cf}]/u.test(value))
      throw new Error("Ürün model veya seri bilgisini kontrol et.");
    const result = value.normalize("NFC").trim();
    if (result.length > 80 || /^[-+=@]/.test(result))
      throw new Error("Ürün model veya seri bilgisini kontrol et.");
    return result || undefined;
  };
  const modelName = label(input.modelName),
    seriesName = label(input.seriesName);
  let lengthCm: string | undefined;
  if (input.lengthCm !== undefined) {
    if (
      typeof input.lengthCm !== "string" ||
      /[\p{Cc}\p{Cf}]/u.test(input.lengthCm)
    )
      throw new Error("Uzunluk santimetre olarak girilmeli.");
    const value = input.lengthCm.trim().replace(/\s*[-–]\s*/g, "-");
    if (value) {
      if (!/^[1-9]\d{0,2}(?:-[1-9]\d{0,2})?$/.test(value))
        throw new Error("Uzunluğu 50 veya 50-65 gibi santimetre olarak gir.");
      const [minimum, maximum = minimum] = value.split("-").map(Number);
      if (!minimum || !maximum || maximum < minimum || maximum > 300)
        throw new Error("Uzunluk aralığını kontrol et (1–300 cm).");
      lengthCm = minimum === maximum ? String(minimum) : value;
    }
  }
  return {
    ...(modelName ? { modelName } : {}),
    ...(seriesName ? { seriesName } : {}),
    ...(lengthCm ? { lengthCm } : {}),
  };
}

export function productVariantLabel(
  p: Pick<
    CatalogProduct,
    "brand" | "modelName" | "seriesName" | "lengthCm" | "colorCode" | "sku"
  >,
) {
  return [
    p.brand,
    p.seriesName,
    p.modelName,
    p.lengthCm ? p.lengthCm + " cm" : "",
    p.colorCode,
    p.sku,
  ]
    .filter(Boolean)
    .join(" · ");
}
