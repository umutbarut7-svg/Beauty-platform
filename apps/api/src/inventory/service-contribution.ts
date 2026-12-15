import type { PrismaService } from "../database/prisma.service.js";

type ContributionRow = {
  serviceId: string;
  serviceName: string;
  currency: string;
  minorUnit: number | null;
  completed: string;
  missingCollection: string;
  missingMaterials: string;
  missingCommission: string;
  collectedMinor: string;
  refundedMinor: string;
  materialMinor: string | null;
  commissionMinor: string | null;
  contributionMinor: string | null;
};

const isoCurrencyScale = JSON.stringify(
  Object.fromEntries(
    Intl.supportedValuesOf("currency").map((currency) => [
      currency,
      new Intl.NumberFormat("en", {
        style: "currency",
        currency,
      }).resolvedOptions().maximumFractionDigits,
    ]),
  ),
);

export async function readServiceContribution(
  db: PrismaService,
  businessId: string,
  since: Date,
  until: Date,
  afterService = "",
  afterCurrency = "",
) {
  const rows = await db.$queryRaw<ContributionRow[]>`
    WITH page_keys AS MATERIALIZED (
      SELECT a."serviceId" COLLATE "C" AS service, a.currency::text COLLATE "C" AS code
      FROM "Appointment" a
      WHERE a."businessId" = ${businessId} AND a.status = 'COMPLETED'
        AND (a."serviceId" COLLATE "C", a.currency::text COLLATE "C") > (${afterService}::text, ${afterCurrency}::text)
        AND a."completedAt" >= ${since} AND a."completedAt" < ${until}
      GROUP BY 1, 2 ORDER BY 1, 2 LIMIT 101
    ), per_appointment AS (
      SELECT a."serviceId", a.currency, scale."minorUnit",
             CASE WHEN billed.products = 0 THEN charges.collected
                  WHEN attribution.verified THEN billed.service - adjustments.service
                  ELSE 0::numeric END AS collected,
             CASE WHEN billed.products = 0 THEN charges.refunded
                  WHEN attribution.verified THEN charges.service_refunded
                  ELSE 0::numeric END AS refunded,
             (charges.entries = 0 OR charges.refunded > charges.collected
               OR (ticket."discountPercent" IS NOT NULL AND billed.products = 0
                   AND (ticket.currency <> a.currency OR charges.collected <> billed.service - adjustments.service))
               OR (billed.products > 0 AND NOT attribution.verified)) AS collection_missing,
             CASE
               WHEN receipt.response->>'noMaterials' = 'true' THEN 0::numeric
               WHEN scale."minorUnit" BETWEEN 0 AND 6 AND materials.entries > 0
                 AND materials.entries = jsonb_array_length(receipt.response->'items')
                 AND materials.entries = materials.costed
               THEN round(materials.cost * power(10::numeric, scale."minorUnit"))
             END AS material,
             CASE WHEN earning.currency = a.currency THEN earning."amountMinor"::numeric
                  WHEN earning.id IS NULL AND rate."basisPoints" = 0 THEN 0::numeric END AS commission
      FROM "Appointment" a
      JOIN page_keys k ON k.service = a."serviceId" AND k.code = a.currency::text
      LEFT JOIN "CurrencyDefinition" c ON c.code = a.currency
      LEFT JOIN "AppointmentTicket" ticket
        ON ticket."businessId" = a."businessId" AND ticket."appointmentId" = a.id AND ticket."createdAt" < ${until}
      CROSS JOIN LATERAL (
        SELECT count(*) FILTER (WHERE line.kind = 'PRODUCT') AS products,
               coalesce(sum(line."unitAmountMinor"::numeric * line.quantity), 0) AS total,
               coalesce(sum(line."unitAmountMinor"::numeric * line.quantity) FILTER (WHERE line.kind = 'SERVICE'), 0) AS service
        FROM "AppointmentTicketLine" line WHERE line."ticketId" = ticket.id
      ) billed
      CROSS JOIN LATERAL (
        SELECT coalesce(sum(r."waivedMinor"), 0) AS total,
               coalesce(sum(r."waivedMinor") FILTER (WHERE line.kind = 'SERVICE'), 0) AS service
        FROM "TicketLineReturn" r
        JOIN "AppointmentTicketLine" line ON line."ticketId" = r."ticketId" AND line.position = r.position
        WHERE r."businessId" = a."businessId" AND r."ticketId" = ticket.id AND r."createdAt" < ${until}
      ) adjustments
      CROSS JOIN LATERAL (
        SELECT coalesce(c."minorUnit", (${isoCurrencyScale}::jsonb->>trim(a.currency))::int) AS "minorUnit"
      ) scale
      LEFT JOIN "StaffEarning" earning ON earning."businessId" = a."businessId" AND earning."appointmentId" = a.id AND earning."createdAt" < ${until}
      LEFT JOIN LATERAL (
        SELECT r."basisPoints" FROM "StaffCommissionRate" r
        WHERE r."businessId" = a."businessId" AND r."staffId" = a."staffId" AND r."effectiveAt" <= a."completedAt"
        ORDER BY r."effectiveAt" DESC, r.id DESC LIMIT 1
      ) rate ON earning.id IS NULL
      LEFT JOIN LATERAL (
        SELECT o.response FROM "InventoryOperation" o
        WHERE o."businessId" = a."businessId" AND o.response->>'kind' = 'APPOINTMENT_CONSUMPTION'
          AND o.response->>'appointmentId' = a.id AND o."createdAt" < ${until}
        ORDER BY o.id LIMIT 1
      ) receipt ON true
      CROSS JOIN LATERAL (
        SELECT count(*) AS entries,
               count(*) FILTER (WHERE m."costCurrency" = a.currency AND m."unitCost" IS NOT NULL) AS costed,
               sum(m.quantity * m."unitCost") AS cost
        FROM "InventoryMovement" m
        WHERE m."businessId" = a."businessId" AND m."appointmentId" = a.id AND m.direction = 'OUT'
          AND m."createdAt" < ${until}
      ) materials
      CROSS JOIN LATERAL (
        SELECT count(*) AS entries, coalesce(sum(l."amountMinor"), 0) AS collected,
               coalesce(sum(refunds.amount), 0) AS refunded,
               coalesce(sum(refunds.assigned), 0) AS assigned_refunded,
               coalesce(sum(refunds.service), 0) AS service_refunded
        FROM "FinancialLedgerEntry" l
        CROSS JOIN LATERAL (
          SELECT coalesce(sum(r."amountMinor"), 0) AS amount,
                 coalesce(sum(r."amountMinor") FILTER (WHERE line.kind IN ('SERVICE', 'PRODUCT')), 0) AS assigned,
                 coalesce(sum(r."amountMinor") FILTER (WHERE line.kind = 'SERVICE'), 0) AS service
          FROM "RefundRecord" r
          LEFT JOIN "TicketLineReturn" returned
            ON returned.id = r."ticketReturnId" AND returned."businessId" = r."businessId" AND returned."ticketId" = ticket.id
          LEFT JOIN "AppointmentTicketLine" line
            ON line."ticketId" = returned."ticketId" AND line.position = returned.position
          WHERE r."businessId" = l."businessId" AND r."originalEntryId" = l.id
            AND r.currency = l.currency AND r."createdAt" < ${until}
        ) refunds
        WHERE l."businessId" = a."businessId" AND l."sourceId" = a.id
          AND l.currency = a.currency AND l."sourceType" IN ('APPOINTMENT', 'BOOKING')
          AND l.type = 'CHARGE' AND l."createdAt" < ${until}
      ) charges
      CROSS JOIN LATERAL (
        SELECT coalesce(ticket.currency = a.currency
          AND charges.collected = billed.total - adjustments.total
          AND charges.refunded = charges.assigned_refunded
          AND charges.service_refunded <= billed.service - adjustments.service, false) AS verified
      ) attribution
      WHERE a."businessId" = ${businessId} AND a.status = 'COMPLETED'
        AND a."completedAt" >= ${since} AND a."completedAt" < ${until}
    )
    SELECT p."serviceId", s.name AS "serviceName", p.currency, p."minorUnit", count(*)::text AS completed,
           (count(*) FILTER (WHERE collection_missing))::text AS "missingCollection",
           (count(*) FILTER (WHERE material IS NULL))::text AS "missingMaterials",
           (count(*) FILTER (WHERE commission IS NULL))::text AS "missingCommission",
           sum(collected)::text AS "collectedMinor", sum(refunded)::text AS "refundedMinor",
           CASE WHEN count(material) = count(*) THEN sum(material)::text END AS "materialMinor",
           CASE WHEN count(commission) = count(*) THEN sum(commission)::text END AS "commissionMinor",
           CASE WHEN NOT bool_or(collection_missing) AND count(material) = count(*) AND count(commission) = count(*)
                THEN sum(collected - refunded - material - commission)::text END AS "contributionMinor"
    FROM per_appointment p
    JOIN "Service" s ON s."businessId" = ${businessId} AND s.id = p."serviceId"
    GROUP BY p."serviceId", s.name, p.currency, p."minorUnit"
    ORDER BY p."serviceId" COLLATE "C", p.currency::text COLLATE "C"
    LIMIT 101
  `;
  const last = rows[99];
  return {
    nextCursor:
      rows.length > 100 && last
        ? [businessId, until.getTime(), last.serviceId, last.currency].join(".")
        : null,
    businessId,
    since,
    until,
    items: rows.slice(0, 100),
    hasMore: rows.length > 100,
  };
}
