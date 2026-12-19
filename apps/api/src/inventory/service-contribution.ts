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
  grossMinor: string | null;
  discountMinor: string | null;
  usage: {
    productId: string;
    productName: string;
    unit: string;
    quantity: string;
  }[];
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
  days: 1 | 7 | 30 = 30,
) {
  const rows = await db.$queryRaw<ContributionRow[]>`
    WITH visits AS MATERIALIZED (
      SELECT a.id, a."serviceId", a."businessId", a.currency, a.price, a."staffId", a."completedAt",
             a."bookedServiceLines", array_prepend(a."serviceId", a."additionalServiceIds") AS ids
      FROM "Appointment" a
      WHERE a."businessId" = ${businessId} AND a.status = 'COMPLETED'
        AND a."completedAt" >= ${since} AND a."completedAt" < ${until}
    ), page_keys AS MATERIALIZED (
      SELECT item.id COLLATE "C" AS service, a.currency::text COLLATE "C" AS code
      FROM visits a CROSS JOIN LATERAL unnest(a.ids) item(id)
      JOIN "Service" s ON s."businessId" = a."businessId" AND s.id = item.id
      WHERE (item.id COLLATE "C", a.currency::text COLLATE "C") > (${afterService}::text, ${afterCurrency}::text)
      GROUP BY 1, 2 ORDER BY 1, 2 LIMIT 101
    ), details AS (
      SELECT a.id, item.id AS "serviceId", item.ord, a.currency, scale."minorUnit",
             quote.gross, sale.net, materials.usage,
             CASE WHEN NOT sale.shared THEN charges.collected
                  WHEN attribution.verified AND quote.gross IS NOT NULL AND sale.net IS NOT NULL THEN sale.net - deductions.waived
                  ELSE 0::numeric END AS collected,
             CASE WHEN NOT sale.shared THEN charges.refunded
                  WHEN attribution.verified AND quote.gross IS NOT NULL AND sale.net IS NOT NULL THEN deductions.refunded
                  ELSE 0::numeric END AS refunded,
             (charges.entries = 0 OR charges.refunded > charges.collected OR sale.net IS NULL
               OR quote.gross IS NULL OR sale.net > quote.gross
               OR (ticket.id IS NOT NULL AND ticket.currency <> a.currency)
               OR (NOT sale.shared AND charges.collected <> sale.net - deductions.waived)
               OR (sale.shared AND NOT attribution.verified)) AS collection_missing,
             CASE
               WHEN receipt.response->>'noMaterials' = 'true' AND materials.entries = 0 THEN 0::numeric
               WHEN scale."minorUnit" BETWEEN 0 AND 6 AND materials.entries > 0
                 AND materials.entries = jsonb_array_length(receipt.response->'items')
                 AND materials.entries = materials.assigned
                 AND materials.entries = materials.valid
                 AND materials.selected = materials.costed
               THEN materials.cost * power(10::numeric, scale."minorUnit")
             END AS raw_material,
             CASE WHEN earning.currency = a.currency THEN earning."amountMinor"::numeric
                  WHEN earning.id IS NULL AND rate."basisPoints" = 0 THEN 0::numeric END AS earned
      FROM visits a
      CROSS JOIN LATERAL unnest(a.ids) WITH ORDINALITY item(id, ord)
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
      LEFT JOIN "AppointmentTicketLine" part ON part."ticketId" = ticket.id AND part.kind = 'SERVICE'
        AND part.position = item.ord AND part."referenceId" = item.id
      CROSS JOIN LATERAL (
        SELECT CASE WHEN scale."minorUnit" BETWEEN 0 AND 6 THEN
          round(power(10::numeric, scale."minorUnit") *
            CASE WHEN cardinality(a.ids) = 1 THEN a.price
              WHEN a."bookedServiceLines"->(item.ord::int - 1)->>'serviceId' = item.id
                AND a."bookedServiceLines"->(item.ord::int - 1)->>'price' ~ '^[0-9]{1,10}[.][0-9]{2}$'
              THEN (a."bookedServiceLines"->(item.ord::int - 1)->>'price')::numeric
                * CASE WHEN NOT ((a."bookedServiceLines"->(item.ord::int - 1)) ? 'quantity') THEN 1
                       WHEN a."bookedServiceLines"->(item.ord::int - 1)->>'quantity' ~ '^[1-9][0-9]{0,2}$'
                       THEN (a."bookedServiceLines"->(item.ord::int - 1)->>'quantity')::numeric END END)
          END AS gross
      ) quote
      CROSS JOIN LATERAL (
        SELECT CASE WHEN ticket.id IS NULL THEN quote.gross ELSE part."unitAmountMinor"::numeric * part.quantity END AS net,
               (cardinality(a.ids) > 1 OR billed.products > 0) AS shared
      ) sale
      CROSS JOIN LATERAL (
        SELECT coalesce(sum(r."waivedMinor"), 0) AS waived,
               coalesce(sum(paid.amount), 0) AS refunded
        FROM "TicketLineReturn" r
        CROSS JOIN LATERAL (
          SELECT sum(f."amountMinor") AS amount FROM "RefundRecord" f
          JOIN "FinancialLedgerEntry" l ON l.id = f."originalEntryId" AND l."businessId" = a."businessId"
            AND l."sourceId" = a.id AND l.currency = a.currency AND l.type = 'CHARGE'
            AND l."sourceType" IN ('APPOINTMENT', 'BOOKING') AND l."createdAt" < ${until}
          WHERE f."businessId" = a."businessId" AND f."ticketReturnId" = r.id
            AND f.currency = a.currency AND f."createdAt" < ${until}
        ) paid
        WHERE r."businessId" = a."businessId" AND r."ticketId" = ticket.id
          AND r.position = part.position AND r."createdAt" < ${until}
      ) deductions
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
               count(*) FILTER (WHERE detail.sid = ANY(a.ids)) AS assigned,
               count(*) FILTER (WHERE detail.sid = item.id) AS selected,
               count(*) FILTER (WHERE effective.quantity BETWEEN 0 AND 999999999999.999) AS valid,
               count(*) FILTER (WHERE detail.sid = item.id AND (effective.quantity = 0 OR
                 (m."costCurrency" = a.currency AND m."unitCost" IS NOT NULL))) AS costed,
               coalesce(sum(effective.quantity * m."unitCost") FILTER (WHERE detail.sid = item.id), 0) AS cost,
               jsonb_agg(jsonb_build_object('productId', m."productId", 'productName', detail.name,
                 'unit', detail.unit, 'quantity', effective.quantity)) FILTER (WHERE detail.sid = item.id AND effective.quantity > 0) AS usage
        FROM "InventoryMovement" m
        CROSS JOIN LATERAL (
          SELECT m.quantity + coalesce(sum(CASE WHEN delta.direction = 'OUT' THEN delta.quantity ELSE -delta.quantity END), 0) AS quantity
          FROM "InventoryMovement" delta
          JOIN "AppointmentMaterialCorrection" revision
            ON revision."businessId" = delta."businessId" AND revision."appointmentId" = delta."appointmentId"
            AND revision."operationId" = delta."correctionOperationId"
          WHERE delta."businessId" = m."businessId" AND delta."appointmentId" = m."appointmentId"
            AND delta."productId" = m."productId" AND delta."originalMovementId" = m.id
            AND revision."createdAt" < ${until} AND delta."createdAt" < ${until}
        ) effective
        LEFT JOIN LATERAL (
          SELECT coalesce(i->>'serviceId', CASE WHEN cardinality(a.ids) = 1 THEN a."serviceId" END) AS sid,
                 i->>'productName' AS name, i->>'unit' AS unit
          FROM jsonb_array_elements(receipt.response->'items') i
          WHERE i->>'movementId' = m.id AND i->>'productId' = m."productId"
        ) detail ON true
        WHERE m."businessId" = a."businessId" AND m."appointmentId" = a.id AND m.direction = 'OUT'
          AND m."originalMovementId" IS NULL AND m."correctionOperationId" IS NULL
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
        SELECT coalesce(CASE WHEN ticket.id IS NULL THEN
            charges.refunded = 0 AND charges.collected = round(a.price * power(10::numeric, scale."minorUnit"))
          ELSE ticket.currency = a.currency
            AND charges.collected = billed.total - adjustments.total
            AND charges.refunded = charges.assigned_refunded
            AND charges.service_refunded <= billed.service - adjustments.service
            AND deductions.waived + deductions.refunded <= sale.net
          END, false) AS verified
      ) attribution
      WHERE EXISTS (SELECT 1 FROM page_keys k WHERE k.service = ANY(a.ids) AND k.code = a.currency::text)
    ), cumulative AS (
      SELECT d.*, sum(net) OVER visit AS basis, sum(net) OVER running AS subtotal,
             sum(raw_material) OVER running AS cost_so_far,
             bool_or(net IS NULL OR gross IS NULL) OVER visit AS incomplete
      FROM details d
      WINDOW visit AS (PARTITION BY id), running AS (PARTITION BY id ORDER BY ord)
    ), per_appointment AS MATERIALIZED (
      -- Round cumulative shares, then take differences to preserve the exact posted commission.
      SELECT c.*, round(cost_so_far) - round(cost_so_far - raw_material) AS material,
             CASE WHEN earned = 0 THEN 0::numeric
                  WHEN NOT incomplete AND basis > 0 THEN
                    round(earned * subtotal / basis) - round(earned * (subtotal - net) / basis)
             END AS commission
      FROM cumulative c JOIN page_keys k ON k.service = c."serviceId" AND k.code = c.currency::text
    ), quantities AS (
      SELECT p."serviceId", p.currency, i->>'productId' AS product, i->>'unit' AS unit,
             max(i->>'productName') AS name, sum((i->>'quantity')::numeric) AS quantity
      FROM per_appointment p CROSS JOIN LATERAL jsonb_array_elements(p.usage) i
      GROUP BY 1, 2, 3, 4
    )
    SELECT p."serviceId", s.name AS "serviceName", p.currency, p."minorUnit", count(*)::text AS completed,
           CASE WHEN count(gross) = count(*) THEN sum(gross)::text END AS "grossMinor",
           CASE WHEN count(gross - net) = count(*) AND bool_and(gross >= net)
                THEN sum(gross - net)::text END AS "discountMinor",
           coalesce((SELECT jsonb_agg(jsonb_build_object('productId', q.product, 'productName', q.name,
               'unit', q.unit, 'quantity', trim_scale(q.quantity)::text) ORDER BY q.product, q.unit)
             FROM quantities q WHERE q."serviceId" = p."serviceId" AND q.currency = p.currency), '[]'::jsonb) AS usage,
           (count(*) FILTER (WHERE collection_missing))::text AS "missingCollection",
           (count(*) FILTER (WHERE material IS NULL))::text AS "missingMaterials",
           (count(*) FILTER (WHERE commission IS NULL))::text AS "missingCommission",
           sum(collected)::text AS "collectedMinor", sum(refunded)::text AS "refundedMinor",
           CASE WHEN count(material) = count(*) THEN sum(material)::text END AS "materialMinor",
           CASE WHEN count(commission) = count(*) THEN sum(commission)::text END AS "commissionMinor",
           CASE WHEN NOT bool_or(collection_missing OR incomplete) AND count(material) = count(*) AND count(commission) = count(*)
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
        ? [
            businessId,
            until.getTime(),
            last.serviceId,
            last.currency,
            ...(days === 30 ? [] : [days]),
          ].join(".")
        : null,
    businessId,
    days,
    since,
    until,
    items: rows.slice(0, 100),
    hasMore: rows.length > 100,
  };
}
