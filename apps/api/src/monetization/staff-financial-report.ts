import type { PrismaService } from "../database/prisma.service.js";

export type StaffFinancialRow = {
  staffId: string | null;
  currency: string;
  accruedMinor: string;
  paidMinor: string;
  unpaidMinor: string;
  productMinor: string;
};

export async function staffFinancialReport(
  tx: Pick<PrismaService, "$queryRawUnsafe">,
  businessId: string,
  from: Date,
  until: Date,
  byStaff: boolean,
): Promise<StaffFinancialRow[]> {
  return tx.$queryRawUnsafe(
    `WITH amounts AS (
       SELECT e."staffId", e.currency,
         CASE WHEN e."createdAt" >= $2 THEN e."amountMinor" ELSE 0 END AS accrued,
         CASE WHEN p."createdAt" >= $2 AND p."createdAt" < $3 THEN e."amountMinor" ELSE 0 END AS paid,
         CASE WHEN p."createdAt" IS NULL OR p."createdAt" >= $3 THEN e."amountMinor" ELSE 0 END AS unpaid,
         0::numeric AS product
       FROM "StaffEarning" e
       LEFT JOIN "StaffEarningPayment" p ON p."businessId"=e."businessId" AND p."earningId"=e.id
       WHERE e."businessId"=$1 AND e."createdAt"<$3
       UNION ALL
       SELECT staff.id, ticket.currency, 0, 0, 0, line."unitAmountMinor"::numeric * line.quantity
       FROM "AppointmentTicket" ticket
       JOIN "AppointmentTicketLine" line ON line."ticketId"=ticket.id AND line.kind='PRODUCT'
       LEFT JOIN "Staff" staff ON $4::boolean AND staff."businessId"=ticket."businessId" AND staff."userId"=ticket."createdById"
       WHERE ticket."businessId"=$1 AND ticket."createdAt">=$2 AND ticket."createdAt"<$3
     )
     SELECT CASE WHEN $4::boolean THEN "staffId" END AS "staffId", currency,
       sum(accrued)::text AS "accruedMinor", sum(paid)::text AS "paidMinor",
       sum(unpaid)::text AS "unpaidMinor", sum(product)::text AS "productMinor"
     FROM amounts GROUP BY 1,2 ORDER BY 1,2`,
    businessId,
    from,
    until,
    byStaff,
  );
}
