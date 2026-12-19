import { ConflictException, NotFoundException } from "@nestjs/common";
import { createHash } from "node:crypto";
import type { Prisma } from "@prisma/client";

const digest = (key: string) => createHash("sha256").update(key).digest("hex");
function invalid(): never {
  throw new ConflictException("Stock receipt cannot be reconciled");
}
function record(v: unknown): Record<string, unknown> {
  if (!v || typeof v !== "object" || Array.isArray(v)) return invalid();
  return v as Record<string, unknown>;
}

// Read committed operations, never the original import, costs or operator notes.
// Opening movements are children of a single batch, not additional manual entries.
export async function stockReceipts(
  tx: Prisma.TransactionClient,
  businessId: string,
  actorId: string,
  after?: string,
) {
  const scope: Prisma.InventoryOperationWhereInput = {
    businessId,
    actorId,
    OR: [
      { type: "CONFIRMED_IMPORT" },
      {
        type: "MOVEMENT",
        response: { path: ["businessId"], equals: businessId },
      },
    ],
  };
  const cursor = after
    ? await tx.inventoryOperation.findFirst({
        where: { ...scope, id: after },
        select: { id: true, createdAt: true },
      })
    : null;
  if (after && !cursor) throw new NotFoundException("Receipt unavailable");
  const rows = await tx.inventoryOperation.findMany({
    where: cursor
      ? {
          AND: [
            scope,
            {
              OR: [
                { createdAt: { lt: cursor.createdAt } },
                { createdAt: cursor.createdAt, id: { lt: cursor.id } },
              ],
            },
          ],
        }
      : scope,
    orderBy: [{ createdAt: "desc" }, { id: "desc" }],
    take: 11,
    select: {
      id: true,
      createdAt: true,
      type: true,
      response: true,
      keyHash: true,
      movement: {
        select: {
          id: true,
          productId: true,
          businessId: true,
          direction: true,
          quantity: true,
          quantityAfter: true,
          product: { select: { businessId: true, sku: true } },
        },
      },
    },
  });
  const page = rows.slice(0, 10);
  const openingKeys = page.flatMap((row) => {
    if (row.type !== "CONFIRMED_IMPORT") return [];
    const lines = record(row.response).items;
    if (!Array.isArray(lines) || lines.length > 50) return invalid();
    return lines.map((line) =>
      digest("opening-stock\0" + row.id + "\0" + String(record(line).id)),
    );
  });
  const children = openingKeys.length
    ? await tx.inventoryOperation.findMany({
        where: {
          businessId,
          actorId,
          type: "MOVEMENT",
          keyHash: { in: openingKeys },
        },
        select: {
          keyHash: true,
          movement: {
            select: {
              businessId: true,
              productId: true,
              direction: true,
              quantity: true,
              product: { select: { unit: true, businessId: true } },
            },
          },
        },
      })
    : [];
  const openings = new Map(
    children.map((child) => [child.keyHash, child.movement] as const),
  );
  const items = page.map((row) => {
    const data = record(row.response);
    if (data.businessId !== businessId) return invalid();
    const base = { id: row.id, createdAt: row.createdAt };
    if (row.type === "MOVEMENT") {
      const m = row.movement;
      if (
        !m ||
        m.businessId !== businessId ||
        m.product.businessId !== businessId ||
        m.id !== data.movementId ||
        m.productId !== data.productId ||
        m.direction !== data.direction ||
        m.quantity.toString() !== data.quantity ||
        m.quantityAfter.toString() !== data.quantityAfter ||
        !Number.isSafeInteger(data.expectedRevision)
      )
        return invalid();
      return {
        ...base,
        kind: "movement",
        sku: m.product.sku,
        direction: m.direction,
        quantity: m.quantity.toString(),
        unit: data.unit,
        quantityAfter: m.quantityAfter.toString(),
      };
    }
    if (
      typeof data.idempotencyKey !== "string" ||
      digest(data.idempotencyKey) !== row.keyHash ||
      !Array.isArray(data.items) ||
      !data.items.length ||
      data.items.length > 50
    )
      return invalid();
    const lines = data.items.map((item) => {
      const line = record(item);
      if (
        typeof line.sku !== "string" ||
        !line.sku.trim() ||
        typeof line.id !== "string"
      )
        return invalid();
      const key = digest("opening-stock\0" + row.id + "\0" + line.id);
      if (!openings.has(key)) return { sku: line.sku, opening: null };
      const m = openings.get(key);
      if (
        !m ||
        m.businessId !== businessId ||
        m.product.businessId !== businessId ||
        m.direction !== "IN" ||
        m.productId !== line.id
      )
        return invalid();
      return {
        sku: line.sku,
        opening: { quantity: m.quantity.toString(), unit: m.product.unit },
      };
    });
    if (new Set(lines.map((l) => l.sku)).size !== lines.length)
      return invalid();
    return { ...base, kind: "import", lines };
  });
  return {
    businessId,
    actorId,
    items,
    nextCursor: rows.length > 10 ? page[9]!.id : null,
  };
}
