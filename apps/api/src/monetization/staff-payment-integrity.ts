import type { PrismaService } from "../database/prisma.service.js";

export interface StaffPaymentIntegrityRow {
  currency: string;
  earningCount: string;
  commissionMismatchCount: string;
  paymentMismatchCount: string;
  unlinkedDrawerCount: string;
}

// Internal read-only audit. Authorize the business before calling.
// Counts are evidence checks, not payment instructions or proof of bank settlement.
export async function staffPaymentIntegrity(
  db: Pick<PrismaService, "$queryRawUnsafe">,
  businessId: string,
  from: Date,
  until: Date,
): Promise<StaffPaymentIntegrityRow[]> {
  if (
    !businessId ||
    !Number.isFinite(from.getTime()) ||
    !Number.isFinite(until.getTime()) ||
    from >= until ||
    until.getTime() - from.getTime() > 366 * 86_400_000
  )
    throw new RangeError("Invalid staff payment audit period");

  return db.$queryRawUnsafe(
    `WITH scoped AS (
      SELECT e.*, p.method, p.reference, p."drawerId",
        p."createdAt" AS "paidAt", p."actorId" AS "paidBy",
        p."earningId" AS "paidEarningId"
      FROM "StaffEarning" e
      LEFT JOIN "StaffEarningPayment" p
        ON p."businessId" = e."businessId" AND p."earningId" = e.id
        AND p."createdAt" < $3
      WHERE e."businessId" = $1 AND e."createdAt" < $3
        AND (e."createdAt" >= $2 OR p."createdAt" >= $2)
    ), findings AS (
      SELECT e.currency, 1 AS earnings,
        CASE WHEN e."appointmentId" IS NOT NULL AND (
          r.id IS NULL OR e."basisPoints" IS NULL
          OR e."basisPoints" NOT BETWEEN 1 AND 10000
          OR e."basisPoints" IS DISTINCT FROM r."basisPoints"
          OR e."serviceMinor" IS NULL OR e."serviceMinor" <= 0
          OR e."amountMinor" <= 0
          OR e."amountMinor"::numeric IS DISTINCT FROM
            floor((e."serviceMinor"::numeric * e."basisPoints" + 5000) / 10000)
        ) THEN 1 ELSE 0 END AS commission_mismatch,
        CASE WHEN e."paidEarningId" IS NOT NULL AND (
          e."paidAt" < e."createdAt" OR e."amountMinor" <= 0
          OR e.method NOT IN ('CASH', 'BANK_TRANSFER')
          OR length(trim(e.reference)) = 0
          OR (e.method = 'BANK_TRANSFER' AND e."drawerId" IS NOT NULL)
          OR (e.method = 'CASH' AND (
            d.id IS NULL OR d.currency IS DISTINCT FROM e.currency
            OR d.direction::text IS DISTINCT FROM 'OUT'
            OR d."amountMinor" IS DISTINCT FROM e."amountMinor"
            OR d."actorId" IS DISTINCT FROM e."paidBy"
            OR d."requestId" IS DISTINCT FROM ('staff-payment:' || e.id)
            OR d."createdAt" < e."createdAt" OR d."createdAt" >= $3
          ))
        ) THEN 1 ELSE 0 END AS payment_mismatch,
        0 AS unlinked_drawer
      FROM scoped e
      LEFT JOIN "StaffCommissionRate" r ON r.id = e."rateId"
        AND r."businessId" = e."businessId" AND r."staffId" = e."staffId"
      LEFT JOIN "CashDrawerMovement" d ON d.id = e."drawerId"
        AND d."businessId" = e."businessId"
      UNION ALL
      SELECT d.currency, 0, 0, 0, 1
      FROM "CashDrawerMovement" d
      WHERE d."businessId" = $1
        AND d."createdAt" >= $2 AND d."createdAt" < $3
        AND d."requestId" LIKE 'staff-payment:%'
        AND NOT EXISTS (
          SELECT 1 FROM "StaffEarningPayment" p
          WHERE p."businessId" = d."businessId"
            AND p."drawerId" = d.id AND p."createdAt" < $3
        )
    )
    SELECT currency,
      sum(earnings)::text AS "earningCount",
      sum(commission_mismatch)::text AS "commissionMismatchCount",
      sum(payment_mismatch)::text AS "paymentMismatchCount",
      sum(unlinked_drawer)::text AS "unlinkedDrawerCount"
    FROM findings GROUP BY currency ORDER BY currency`,
    businessId,
    from,
    until,
  );
}
