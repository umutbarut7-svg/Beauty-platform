import type { PrismaService } from "../database/prisma.service.js";

export interface AICostTotal {
  currency: string;
  costMicroMinor: string;
  receiptCount: string;
}

// Internal read helper: caller must authorize access to businessId.
// Numeric aggregation avoids overflow when summing many bigint receipts.
export async function readAICostTotals(
  db: Pick<PrismaService, "$queryRawUnsafe">,
  businessId: string,
  start: Date,
  end: Date,
): Promise<AICostTotal[]> {
  if (
    !businessId ||
    !Number.isFinite(start.getTime()) ||
    !Number.isFinite(end.getTime()) ||
    start.getTime() >= end.getTime() ||
    end.getTime() - start.getTime() > 366 * 86_400_000
  )
    throw new RangeError("Invalid AI cost reporting period");

  return db.$queryRawUnsafe(
    `SELECT currency,
        SUM("costMicroMinor"::numeric)::text AS "costMicroMinor",
        COUNT(*)::text AS "receiptCount"
      FROM "AICostReceipt"
      WHERE "businessId" = $1 AND "occurredAt" >= $2 AND "occurredAt" < $3
      GROUP BY currency ORDER BY currency`,
    businessId,
    start,
    end,
  );
}
