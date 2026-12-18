-- Synthetic salon-day acceptance only. Require nonempty evidence on the same copy.
SELECT
  EXISTS (SELECT FROM public."Appointment" WHERE status='CANCELLED')
  AND EXISTS (SELECT FROM public."Appointment" WHERE "businessCustomerId" IS NOT NULL)
  AND NOT EXISTS (
    SELECT FROM public."Appointment" a
    LEFT JOIN public."BusinessCustomer" b ON b.id=a."businessCustomerId" AND b."businessId"=a."businessId"
    LEFT JOIN public."Staff" s ON s.id=a."staffId" AND s."businessId"=a."businessId"
    LEFT JOIN public."Service" v ON v.id=a."serviceId" AND v."businessId"=a."businessId"
    WHERE (a."businessCustomerId" IS NOT NULL AND b.id IS NULL)
       OR (a."staffId" IS NOT NULL AND s.id IS NULL)
       OR (a."serviceId" IS NOT NULL AND v.id IS NULL)
       OR (a."customerId" IS NOT NULL AND b."userCustomerId" IS NOT NULL AND a."customerId" <> b."userCustomerId")
  ) AS visits,
  EXISTS (SELECT FROM public."StaffEarning" WHERE "appointmentId" IS NOT NULL)
  AND NOT EXISTS (
    SELECT FROM public."StaffEarning" e
    LEFT JOIN public."Appointment" a ON (a.id,a."businessId",a."staffId",a.currency)
      = (e."appointmentId",e."businessId",e."staffId",e.currency)
    WHERE e."appointmentId" IS NOT NULL AND (a.id IS NULL OR e."basisPoints" NOT BETWEEN 0 AND 10000
      OR e."amountMinor" IS DISTINCT FROM round(e."serviceMinor"::numeric * e."basisPoints" / 10000))
  ) AS personal_commission,
  EXISTS (SELECT FROM public."CashShift" WHERE "closedAt" IS NOT NULL)
  AND NOT EXISTS (SELECT FROM public."CashShift" WHERE "closedAt" IS NOT NULL AND
    ("countedClosingMinor" IS NULL OR "countedClosingMinor" IS DISTINCT FROM "expectedClosingMinor"+"closingVarianceMinor"))
  AND NOT EXISTS (
    SELECT FROM public."FinancialLedgerEntry" e WHERE e."cashShiftId" IS NOT NULL AND NOT EXISTS (
      SELECT FROM public."CashShift" s WHERE (s.id,s."businessId",s.currency)=(e."cashShiftId",e."businessId",e.currency)))
  AND NOT EXISTS (SELECT FROM public."FinancialLedgerEntry" WHERE "idempotencyKey" IS NOT NULL
    GROUP BY "businessId","idempotencyKey" HAVING count(*)>1) AS till,
  EXISTS (SELECT FROM public."RefundRecord")
  AND NOT EXISTS (
    SELECT FROM public."RefundRecord" r
    LEFT JOIN public."FinancialLedgerEntry" e ON (e.id,e."businessId",e.currency)=(r."originalEntryId",r."businessId",r.currency)
    LEFT JOIN public."FinancialLedgerEntry" f ON (f.id,f."businessId",f.currency)=(r."ledgerEntryId",r."businessId",r.currency)
    WHERE e.id IS NULL OR f.id IS NULL OR f.id=e.id OR abs(f."amountMinor")<>r."amountMinor"
       OR abs(e."amountMinor") < (SELECT sum(x."amountMinor") FROM public."RefundRecord" x WHERE x."originalEntryId"=e.id)
  ) AS refunds,
  EXISTS (SELECT FROM public."B2BQuoteRequest" WHERE "receivedQuantity">0)
  AND NOT EXISTS (
    SELECT FROM public."B2BQuoteRequest" q WHERE q."receivedQuantity">0 AND
    (q."receivedQuantity">q.quantity OR q."receivedQuantity" IS DISTINCT FROM (
      SELECT sum(m.quantity) FROM public."InventoryMovement" m JOIN public."InventoryOperation" o
        ON (m."operationId",m."businessId")=(o.id,o."businessId")
      WHERE m.direction='IN' AND m."businessId"=q."buyerBusinessId" AND m."productId"=q."stockProductId"
        AND o.response->>'purchaseQuoteId'=q.id AND o.response->>'movementId'=m.id))
  ) AS inbound,
  EXISTS (SELECT FROM public."AppointmentMaterialCorrection")
    AND EXISTS (SELECT FROM public."ProductOrder" WHERE status='DELIVERED')
    AND EXISTS (SELECT FROM public."TicketLineReturn")
    AND EXISTS (SELECT FROM public."AppointmentTicketLine") AS coverage;
