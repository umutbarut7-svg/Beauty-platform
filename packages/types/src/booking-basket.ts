export type RequestedProduct = {
  productId: string;
  name: string;
  quantity: number;
  price: string;
  currency: string;
};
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
      !/^[A-Z]{3}$/.test(r.currency)
    )
      throw new Error("Invalid requested product");
    seen.add(r.productId);
    return {
      productId: r.productId,
      name: r.name,
      quantity: r.quantity,
      price: r.price,
      currency: r.currency,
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
