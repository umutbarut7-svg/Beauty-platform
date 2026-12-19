import { createHash } from "node:crypto";
import { BadRequestException, ConflictException } from "@nestjs/common";
import type { Prisma } from "@prisma/client";
import { bookingBasket } from "@beauty-platform/types";

type Item = {
  productId: string;
  price: string;
  quantity: number;
  expectedVariant?: string;
};
export function orderInput(
  businessId: string,
  currency: string,
  items: Item[],
) {
  if (
    !Array.isArray(items) ||
    !items.length ||
    items.length > 20 ||
    items.some(
      (i) =>
        !i ||
        typeof i.productId !== "string" ||
        !/^[A-Za-z0-9_-]{1,64}$/.test(i.productId) ||
        !Number.isInteger(i.quantity) ||
        i.quantity < 1 ||
        i.quantity > 99 ||
        typeof i.price !== "string" ||
        !/^\d{1,10}(?:\.\d{1,2})?$/.test(i.price) ||
        Number(i.price) <= 0 ||
        (i.expectedVariant !== undefined &&
          !bookingBasket.validProductVariantKey(i.expectedVariant)),
    ) ||
    new Set(items.map((i) => i.productId)).size !== items.length
  )
    throw new BadRequestException("Invalid product order");
  const products = items
    .map(({ productId, price, quantity, expectedVariant }) => ({
      productId,
      price: Number(price).toFixed(2),
      quantity,
      ...(expectedVariant !== undefined ? { expectedVariant } : {}),
    }))
    .sort((a, b) => a.productId.localeCompare(b.productId, "en"));
  return {
    products,
    requestHash: createHash("sha256")
      .update(JSON.stringify([businessId, currency, products]))
      .digest("hex"),
  };
}

export function orderedProducts(snapshot: Prisma.JsonValue) {
  if (!Array.isArray(snapshot) || !snapshot.length || snapshot.length > 20)
    throw new ConflictException("Invalid product order");
  return snapshot.map((i) => {
    if (
      !i ||
      typeof i !== "object" ||
      Array.isArray(i) ||
      typeof i.productId !== "string" ||
      typeof i.name !== "string" ||
      typeof i.price !== "string" ||
      !/^\d{1,10}\.\d{2}$/.test(i.price) ||
      typeof i.quantity !== "number" ||
      !Number.isInteger(i.quantity) ||
      i.quantity < 1 ||
      i.quantity > 99 ||
      ((i.expectedVariant !== undefined || i.variantLabel !== undefined) &&
        (!bookingBasket.validProductVariantKey(i.expectedVariant) ||
          !bookingBasket.validProductVariantLabel(i.variantLabel)))
    )
      throw new ConflictException("Invalid order snapshot");
    return {
      productId: i.productId,
      name: i.name,
      quantity: i.quantity,
      price: i.price,
      ...(typeof i.expectedVariant === "string" &&
      typeof i.variantLabel === "string"
        ? { expectedVariant: i.expectedVariant, variantLabel: i.variantLabel }
        : {}),
    };
  });
}

export function orderSummary(
  snapshot: Prisma.JsonValue,
  status: string,
  lines: { referenceId: string; returns: { quantity: number }[] }[],
) {
  let total = 0n,
    returned = 0,
    count = 0;
  const products = orderedProducts(snapshot).map((item) => {
    const line = lines.find((l) => l.referenceId === item.productId);
    const returnedQuantity =
      line?.returns.reduce((sum, r) => sum + r.quantity, 0) ?? 0;
    returned += returnedQuantity;
    count += item.quantity;
    total += BigInt(item.price.replace(".", "")) * BigInt(item.quantity);
    return { ...item, returnedQuantity };
  });
  return {
    products,
    total: String(total / 100n) + "." + String(total % 100n).padStart(2, "0"),
    status:
      returned === count
        ? "RETURNED"
        : returned
          ? "PARTIALLY_RETURNED"
          : status,
  };
}
