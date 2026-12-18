import { ConflictException } from "@nestjs/common";
import type { Prisma } from "@prisma/client";
import {
  b2bKnownVariantMatches,
  b2bVariantSnapshot,
  readB2BVariantSnapshot,
} from "@beauty-platform/types";

export const b2bVariantSelect = {
  brand: true,
  colorCode: true,
  modelName: true,
  seriesName: true,
  lengthCm: true,
  packageNetQuantity: true,
} as const;
type ProductVariant = {
  brand?: string | null;
  colorCode?: string | null;
  modelName?: string | null;
  seriesName?: string | null;
  lengthCm?: string | null;
  packageNetQuantity?: { toString(): string } | null;
  unit?: string;
};
export function captureB2BVariant(product: ProductVariant) {
  try {
    return b2bVariantSnapshot({
      ...product,
      packageNetQuantity: product.packageNetQuantity?.toString() ?? null,
    });
  } catch {
    throw new ConflictException("Stock product variant is invalid");
  }
}
function quoteVariant(snapshot: unknown) {
  try {
    return readB2BVariantSnapshot(snapshot);
  } catch {
    throw new ConflictException("Quote variant cannot be verified");
  }
}

// Narrow search before pagination. Unspecified supplier fields do not imply
// a match. The operator still explicitly confirms the physical product.
export function knownB2BVariantWhere(
  raw: unknown,
): Prisma.CatalogProductWhereInput {
  const v = quoteVariant(raw);
  if (!v) return {};
  const where: Prisma.CatalogProductWhereInput = {};
  for (const field of [
    "brand",
    "colorCode",
    "modelName",
    "seriesName",
    "lengthCm",
  ] as const)
    if (v[field] !== null)
      where[field] = { equals: v[field], mode: "insensitive" };
  if (v.packageNetQuantity !== null)
    where.packageNetQuantity = v.packageNetQuantity;
  return where;
}
export function assertB2BStockVariant(raw: unknown, product: ProductVariant) {
  if (!b2bKnownVariantMatches(quoteVariant(raw), captureB2BVariant(product)))
    throw new ConflictException(
      "Receiving stock product does not match the quoted variant",
    );
}
