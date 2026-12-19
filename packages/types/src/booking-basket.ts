export type RequestedProduct = {
  productId: string;
  name: string;
  quantity: number;
  price: string;
  currency: string;
  expectedVariant?: string;
  variantLabel?: string;
};
export function validProductVariantKey(value: unknown): value is string {
  return typeof value === "string" && /^[a-f0-9]{64}$/.test(value);
}
export function validProductVariantLabel(value: unknown): value is string {
  return (
    typeof value === "string" &&
    value.length > 0 &&
    value.length <= 500 &&
    !/[\p{Cc}\p{Cf}]/u.test(value)
  );
}
const money = /^\d{1,10}(?:\.\d{1,2})?$/;
export function productSelection(value: unknown) {
  if (value == null) return {};
  if (!Array.isArray(value) || value.length > 20)
    throw new Error("Invalid product requests");
  const seen = new Set<string>();
  const requestedProducts = value.map((item: unknown) => {
    const r = item as RequestedProduct;
    if (
      !r ||
      typeof r.productId !== "string" ||
      !/^[A-Za-z0-9_-]{1,64}$/.test(r.productId) ||
      seen.has(r.productId) ||
      typeof r.name !== "string" ||
      !r.name.trim() ||
      r.name.length > 200 ||
      !Number.isInteger(r.quantity) ||
      r.quantity < 1 ||
      r.quantity > 99 ||
      typeof r.price !== "string" ||
      !money.test(r.price) ||
      typeof r.currency !== "string" ||
      !/^[A-Z]{3}$/.test(r.currency) ||
      ((r.expectedVariant !== undefined || r.variantLabel !== undefined) &&
        (!validProductVariantKey(r.expectedVariant) ||
          !validProductVariantLabel(r.variantLabel)))
    )
      throw new Error("Invalid requested product");
    seen.add(r.productId);
    return {
      productId: r.productId,
      name: r.name,
      quantity: r.quantity,
      price: r.price,
      currency: r.currency,
      ...(r.expectedVariant !== undefined
        ? { expectedVariant: r.expectedVariant, variantLabel: r.variantLabel }
        : {}),
    };
  });
  return { requestedProducts };
}

export function total(
  lines: readonly { price: string; quantity?: number; currency: string }[],
  currency: string,
) {
  let amount = 0n;
  for (const line of lines) {
    const n = line.quantity ?? 1;
    if (
      !money.test(line.price) ||
      line.currency !== currency ||
      !Number.isInteger(n) ||
      n < 1 ||
      n > 99
    )
      throw new Error("Sepet tutarı doğrulanamadı.");
    const [whole, frac = ""] = line.price.split(".");
    amount += (BigInt(whole!) * 100n + BigInt(frac.padEnd(2, "0"))) * BigInt(n);
  }
  return String(amount / 100n) + "." + String(amount % 100n).padStart(2, "0");
}

// Opt-in only. No inference from category, price or service name.
export function perUnit(measure?: string | null) {
  return (
    typeof measure === "string" && /^adet(?:$|\s*·\s*\S)/i.test(measure.trim())
  );
}
export function serviceSubtotal(price: string, quantity: number) {
  if (
    !money.test(price) ||
    !Number.isInteger(quantity) ||
    quantity < 1 ||
    quantity > 999
  )
    throw new Error("Geçersiz hizmet fiyatı veya adedi");
  const [whole, frac = ""] = price.split(".");
  const amount =
    (BigInt(whole!) * 100n + BigInt(frac.padEnd(2, "0"))) * BigInt(quantity);
  return String(amount / 100n) + "." + String(amount % 100n).padStart(2, "0");
}

// Never truncate a pasted count or reuse the last valid quote after an invalid edit.
export function serviceAmount(price: string, raw: string) {
  if (!/^[1-9]\d{0,2}$/.test(raw) || !money.test(price)) return null;
  const amount = serviceSubtotal(price, Number(raw));
  return money.test(amount) ? amount : null;
}
