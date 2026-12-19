import type { ProductImportRow, InventoryUnit } from "./mvp-inventory.js";
import { normalizeProductVariant } from "./product-variant.js";

// The explicit marker keeps legacy 7–9 and 5–6 column layouts unambiguous.
// Optional later cells may be blank; never infer colour, length or package size.
function variantTail(
  cells: string[],
  index: number,
  unit: string,
  supplies: boolean,
) {
  if (!cells.some(Boolean)) return {};
  const [marker, ...tail] = cells;
  const [brand, colorCode, modelName, seriesName, lengthCm, rawPackage] =
    supplies ? [...tail, ""] : ["", ...tail];
  const packageNetQuantity = (rawPackage ?? "").replace(",", ".");
  if (
    marker !== "VARYANT" ||
    tail.length > 5 ||
    !tail.some(Boolean) ||
    (brand &&
      (brand.length > 120 ||
        /[\p{Cc}\p{Cf}]/u.test(brand) ||
        /^[-+=@]/.test(brand))) ||
    (colorCode && !/^[A-Za-z0-9][A-Za-z0-9. /+_-]{0,39}$/.test(colorCode)) ||
    (packageNetQuantity &&
      (supplies ||
        unit === "UNIT" ||
        !/^(?:0|[1-9]\d{0,11})(?:\.\d{1,3})?$/.test(packageNetQuantity) ||
        Number(packageNetQuantity) <= 0))
  )
    throw new Error(`${index + 1}. satırdaki VARYANT sütunlarını kontrol et.`);
  try {
    return {
      ...(brand ? { brand } : {}),
      ...(colorCode ? { colorCode } : {}),
      ...normalizeProductVariant({ modelName, seriesName, lengthCm }),
      ...(packageNetQuantity ? { packageNetQuantity } : {}),
    };
  } catch {
    throw new Error(
      `${index + 1}. satırdaki model, seri ve uzunluğu kontrol et.`,
    );
  }
}

/** Tab-separated paste from a sheet; decimals accept a comma, never thousands separators. */
export function parseProductRows(text: string): ProductImportRow[] {
  const lines = text.replace(/\r\n?/g, "\n").replace(/\n+$/, "").split("\n");
  if (!text.trim() || text.length > 50000 || lines.length > 50)
    throw new Error("Tek seferde 1–50 ürün ekleyebilirsin.");
  const seen = new Set<string>();
  return lines.map((line, index) => {
    const columns = line.split("\t").map((value) => value.trim());
    const [
      rawSku = "",
      name = "",
      brand = "",
      rawPrice = "",
      currency = "",
      unit = "",
      rawThreshold = "",
      rawOpening = "",
      rawCost = "",
    ] = columns;
    const openingQuantity = rawOpening.replace(",", "."),
      unitCost = rawCost.replace(",", ".");
    const sku = rawSku.toUpperCase(),
      price = rawPrice.replace(",", "."),
      lowStockThreshold = rawThreshold.replace(",", ".");
    if (
      columns.length < 7 ||
      columns.length > 15 ||
      (openingQuantity !== "" &&
        (!/^(?:0|[1-9]\d{0,11})(?:\.\d{1,3})?$/.test(openingQuantity) ||
          (unit === "UNIT" && !Number.isInteger(Number(openingQuantity))))) ||
      (unitCost !== "" && !/^\d{1,10}(?:\.\d{1,6})?$/.test(unitCost)) ||
      !/^[A-Z0-9][A-Z0-9._-]{0,63}$/.test(sku) ||
      !name ||
      name.length > 120 ||
      brand.length > 120 ||
      !/^\d{1,10}(?:\.\d{1,2})?$/.test(price) ||
      !/^[A-Z]{3}$/.test(currency) ||
      !["UNIT", "ML", "G"].includes(unit) ||
      !/^(?:0|[1-9]\d{0,11})(?:\.\d{1,3})?$/.test(lowStockThreshold) ||
      (unit === "UNIT" && !/^\d+(?:\.0{1,3})?$/.test(lowStockThreshold))
    )
      throw new Error(
        `${index + 1}. satırdaki kod, ad, fiyat, para birimi, birim, açılış miktarı, maliyet veya eşik bilgisini kontrol et.`,
      );
    if (seen.has(sku))
      throw new Error(
        `${index + 1}. satırdaki ürün kodu listede tekrar ediyor.`,
      );
    seen.add(sku);
    return {
      sku,
      name,
      ...(brand ? { brand } : {}),
      price,
      currency,
      unit: unit as InventoryUnit,
      lowStockThreshold,
      ...(openingQuantity ? { openingQuantity } : {}),
      ...(unitCost ? { unitCost } : {}),
      ...variantTail(columns.slice(9), index, unit, false),
    };
  });
}

// Internal supplies only. The fifth field is either an explicit piece marker
// or grams per sealed package. Never infer packaging from a SKU or name.
export function parseSupplyOpening(text: string): ProductImportRow[] {
  return previewSupplyOpening(text).products;
}
export function previewSupplyOpening(text: string) {
  const looseGrams: Record<string, string> = Object.create(null);
  // Sum up to 50 measured portions at their exact pack price before rounding
  // the entire count to kuruş. Individually rounded portions can drift.
  let numerator = 0n,
    denominator = 1n;
  let purchase = 0n,
    converted = 0n;
  const lines = text.replace(/\r\n?/g, "\n").replace(/\n+$/, "").split("\n");
  if (!text.trim() || text.length > 50000 || lines.length > 50)
    throw new Error("Tek seferde 1–50 sarf ürünü ekleyebilirsin.");
  const seen = new Set<string>();
  const products = lines.map((line, index) => {
    const cells = line.split("\t").map((s) => s.trim());
    const [code = "", name = "", count = "", rawCost = "", measure = ""] =
      cells;
    const cost = rawCost.replace(",", ".");
    const pieces = measure.toLocaleUpperCase("tr-TR") === "ADET";
    const grams = measure.replace(",", ".");
    const loose = (cells[5] ?? "").replace(",", ".");
    if (
      cells.length < 5 ||
      cells.length > 12 ||
      (loose !== "" &&
        (pieces || !/^(0|[1-9]\d{0,11})(?:\.\d{1,3})?$/.test(loose))) ||
      !/^(0|[1-9]\d{0,11})$/.test(count) ||
      !/^\d{1,10}(?:\.\d{1,2})?$/.test(cost) ||
      (!pieces && !/^(0|[1-9]\d{0,11})(?:\.\d{1,3})?$/.test(grams))
    )
      throw new Error(
        index +
          1 +
          ". satırda adet, alış tutarı ve ambalaj gramını kontrol et.",
      );
    const base = parseProductRows(
      [code, name, "", "0", "TRY", pieces ? "UNIT" : "G", "0"].join("\t"),
    )[0]!;
    if (seen.has(base.sku))
      throw new Error(index + 1 + ". satırdaki ürün kodu tekrar ediyor.");
    seen.add(base.sku);
    const scaled = (s: string, digits: number) => {
      const [a, b = ""] = s.split(".");
      return BigInt(a! + b.padEnd(digits, "0"));
    };
    const decimal = (n: bigint, digits: number) => {
      const unit = 10n ** BigInt(digits);
      return n / unit + "." + (n % unit).toString().padStart(digits, "0");
    };
    const net = pieces ? 1000n : scaled(grams, 3);
    // The optional last column is the measured total across open containers.
    // Do not multiply it by the number of sealed packs or charge another pack.
    const extra = scaled(loose || "0", 3);
    if (extra) looseGrams[base.sku] = decimal(extra, 3);
    const amount = BigInt(count) * net + extra;
    const cents = scaled(cost, 2);
    if (!net || !cents || amount > 999999999999999n)
      throw new Error(index + 1 + ". satırda geçersiz miktar veya maliyet.");
    // TRY per gram, rounded once to the six decimal places held by PostgreSQL.
    const micros = (cents * 10000000n + net / 2n) / net;
    if (!micros || micros > 9999999999999999n)
      throw new Error(index + 1 + ". satırın birim maliyeti kaydedilemiyor.");
    if (extra) {
      numerator = numerator * net + extra * cents * denominator;
      denominator *= net;
    }
    purchase += BigInt(count) * cents;
    converted += micros * amount;
    return {
      ...base,
      ...variantTail(cells.slice(6), index, pieces ? "UNIT" : "G", true),
      openingQuantity: pieces ? count : decimal(amount, 3),
      unitCost: decimal(micros, 6),
      ...(!pieces ? { packageNetQuantity: grams } : {}),
    };
  });

  const money = (c: bigint) =>
    (c / 100n).toLocaleString("tr-TR") +
    "," +
    (c % 100n).toString().padStart(2, "0") +
    " TL";
  const openCents = (numerator + denominator / 2n) / denominator;
  const counted = purchase + openCents;
  const stored = (converted + 5000000n) / 10000000n;
  const variance = stored - counted;
  return {
    openValue: money(openCents),
    counted: money(counted),
    countedMinor: counted.toString(),
    rounding:
      variance === 0n
        ? null
        : variance > 0n
          ? "+" + money(variance)
          : "-" + money(-variance),
    products,
    looseGrams,
    purchase: money(purchase),
    converted: money(stored),
  };
}
