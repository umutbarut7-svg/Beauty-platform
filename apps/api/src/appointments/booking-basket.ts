import { BadRequestException, ConflictException } from "@nestjs/common";
import { Prisma } from "@prisma/client";
import type { PrismaService } from "../database/prisma.service.js";
import { inventoryEnabled } from "../inventory/inventory-policy.js";

import { b2bVariantSelect } from "../b2b/b2b-variant.js";
import { publicProductVariant } from "../inventory/public-product-variant.js";
import { bookingBasket } from "@beauty-platform/types";
// Quantities are positional, in the same order as primary and additional IDs.
export function quantities(raw: string | undefined, length: number): number[] {
  if (raw === undefined) return Array<number>(length).fill(1);
  if (
    typeof raw !== "string" ||
    !/^[1-9][0-9]{0,2}(?:,[1-9][0-9]{0,2}){0,3}$/.test(raw) ||
    raw.split(",").length !== length
  )
    throw new BadRequestException("Invalid service quantities");
  return raw.split(",").map(Number);
}
export function pricedUnits(
  unit: Prisma.Decimal,
  measure: string | null | undefined,
  n: number,
) {
  if (n === 1) return unit;
  if (!bookingBasket.perUnit(measure))
    throw new BadRequestException("Service is not sold per unit");
  return new Prisma.Decimal(unit).times(n);
}
export function validateExtras(primary: string, extras: readonly string[]) {
  if (
    extras.length > 3 ||
    new Set([primary, ...extras]).size !== extras.length + 1 ||
    extras.some((id) => !/^[A-Za-z0-9_-]{1,64}$/.test(id))
  )
    throw new BadRequestException("Invalid additional services");
}

// Only accept additional services assigned to this exact staff profile.
// Reserve their preparation and cleanup INSIDE the extended appointment.
export async function serviceExtras(
  db: PrismaService,
  businessId: string,
  staffId: string,
  primary: string,
  ids: string[],
  currency: string,
  counts?: number[],
) {
  validateExtras(primary, ids);
  const rows = await db.staffProfileService.findMany({
    where: {
      businessId,
      staffId,
      isActive: true,
      serviceId: { in: ids },
      service: {
        businessId,
        isActive: true,
        isBookable: true,
        currency,
        resourceRequirements: { none: {} },
      },
    },
    select: {
      serviceId: true,
      customPrice: true,
      customDurationMinutes: true,
      service: {
        select: {
          name: true,
          price: true,
          measure: true,
          durationMinutes: true,
          bufferBeforeMinutes: true,
          bufferAfterMinutes: true,
        },
      },
    },
  });
  const names: string[] = [];
  const prices: string[] = [];
  let minutes = 0,
    amount = new Prisma.Decimal(0);
  for (const [index, id] of ids.entries()) {
    const row = rows.find((x: { serviceId: string }) => x.serviceId === id);
    if (!row)
      throw new ConflictException("Service unavailable for this professional");
    const s = row.service;
    const duration = row.customDurationMinutes ?? s.durationMinutes;
    const price = row.customPrice ?? s.price;
    if (
      duration < 1 ||
      s.bufferBeforeMinutes < 0 ||
      s.bufferAfterMinutes < 0 ||
      new Prisma.Decimal(price).isNegative()
    )
      throw new ConflictException("Invalid service option");
    minutes += duration + s.bufferBeforeMinutes + s.bufferAfterMinutes;
    amount = amount.plus(
      pricedUnits(price, s.measure, counts?.[index + 1] ?? 1),
    );
    names.push(s.name);
    prices.push(new Prisma.Decimal(price).toFixed(2));
  }
  return { names, prices, minutes, amount };
}

export async function productRequests(
  db: PrismaService,
  businessId: string,
  currency: string,
  lines: {
    productId: string;
    quantity: number;
    price: string;
    expectedVariant?: string;
  }[],
) {
  if (
    !inventoryEnabled() ||
    lines.length > 20 ||
    new Set(lines.map((l) => l.productId)).size !== lines.length
  )
    throw new BadRequestException("Invalid product selection");
  const products = await db.catalogProduct.findMany({
    where: {
      businessId,
      isActive: true,
      isPublic: true,
      currency,
      unit: "UNIT",
      id: { in: lines.map((l) => l.productId) },
    },
    select: {
      id: true,
      price: true,
      name: true,
      stockQuantity: true,
      sku: true,
      unit: true,
      ...b2bVariantSelect,
    },
  });
  return lines.map((line) => {
    const p = products.find((x) => x.id === line.productId);
    if (
      !p ||
      !Number.isInteger(line.quantity) ||
      line.quantity < 1 ||
      line.quantity > 99 ||
      p.stockQuantity.lt(line.quantity) ||
      !p.price.equals(line.price)
    )
      throw new ConflictException("Product availability or price changed");
    const variant =
      line.expectedVariant !== undefined ? publicProductVariant(p) : undefined;
    if (variant && variant.variantKey !== line.expectedVariant)
      throw new ConflictException("Product variant changed; select again");
    return {
      productId: p.id,
      name: p.name,
      quantity: line.quantity,
      price: p.price.toFixed(2),
      currency,
      ...(variant
        ? {
            expectedVariant: variant.variantKey,
            variantLabel: variant.variantLabel,
          }
        : {}),
    };
  });
}
