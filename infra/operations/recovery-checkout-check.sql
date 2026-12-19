-- Candidate only, offline restored copy with workers stopped and full visibility.
-- Require one row of all true. Errors or absent results fail closed.
-- No customer data leaves the query. This does not authorize dispatch or release.
WITH receipts AS NOT MATERIALIZED (
  SELECT * FROM public."CrmCreateReceipt"
  WHERE operation IN ('CUSTOMER_PICKUP_PENDING','CUSTOMER_BOOKING_PENDING','CUSTOMER_BOOKING_KEY')
), orders AS NOT MATERIALIZED (
  SELECT o.*, CASE WHEN jsonb_typeof(o.products) = 'array' THEN o.products ELSE '[]'::jsonb END AS basket
  FROM public."ProductOrder" o
)
SELECT
  NOT (pg_catalog.row_security_active('public."ProductOrder"'::regclass)
    OR pg_catalog.row_security_active('public."CrmCreateReceipt"'::regclass)
    OR pg_catalog.row_security_active('public."Appointment"'::regclass)
    OR pg_catalog.row_security_active('public."Customer"'::regclass)
    OR pg_catalog.row_security_active('public."AppointmentTicket"'::regclass)
    OR pg_catalog.row_security_active('public."AppointmentTicketLine"'::regclass)
    OR pg_catalog.row_security_active('public."TicketLineReturn"'::regclass)) AS full_visibility,
  NOT EXISTS (
    SELECT FROM receipts r
    WHERE r.key IS DISTINCT FROM CASE
      WHEN r.operation = 'CUSTOMER_BOOKING_KEY' THEN 'self-booking:' || r."requestHash"
      ELSE 'checkout:' || encode(sha256(convert_to('[' || to_json(r."actorId")::text ||
        CASE WHEN r.operation = 'CUSTOMER_PICKUP_PENDING' THEN ',"pickup"]' ELSE ',"booking"]' END, 'UTF8')), 'hex')
      END
    OR CASE WHEN r.operation = 'CUSTOMER_PICKUP_PENDING' THEN NOT EXISTS (
      SELECT FROM orders o WHERE o.id = r."resultId" AND o."businessId" = r."businessId" AND o."userId" = r."actorId"
        AND r."requestHash" = encode(sha256(convert_to(
          '[' || to_json(r."actorId")::text || ',' || to_json(r."businessId")::text ||
          ',"pickup",' || to_json(o."requestId")::text || ']', 'UTF8')), 'hex')
    ) ELSE NOT EXISTS (
      SELECT FROM public."Appointment" a JOIN public."Customer" c ON c.id = a."customerId"
      WHERE a.id = r."resultId" AND a."businessId" = r."businessId" AND c."userId" = r."actorId"
    ) END
    OR (r.operation = 'CUSTOMER_BOOKING_PENDING' AND NOT EXISTS (
      SELECT FROM receipts k WHERE k.operation = 'CUSTOMER_BOOKING_KEY'
      AND k."businessId" = r."businessId" AND k."actorId" = r."actorId"
      AND k."resultId" = r."resultId" AND k."requestHash" = r."requestHash"
      AND k.key = 'self-booking:' || r."requestHash"
    ))
  ) AS receipt_scope,
  NOT EXISTS (
    SELECT FROM orders o LEFT JOIN public."AppointmentTicket" t
      ON t.id = o."ticketId" AND t."businessId" = o."businessId"
    WHERE o.status NOT IN ('PENDING','CANCELLED','DELIVERED')
      OR (o.status = 'DELIVERED') IS DISTINCT FROM (o."ticketId" IS NOT NULL)
      OR jsonb_array_length(o.basket) NOT BETWEEN 1 AND 20
      OR jsonb_array_length(o.basket) <> (SELECT count(DISTINCT p->>'productId') FROM jsonb_array_elements(o.basket) p)
      -- Validate stored order snapshots even before fulfilment or after cancellation.
      OR EXISTS (
        SELECT FROM jsonb_array_elements(o.basket) p
        WHERE jsonb_typeof(p->'productId') IS DISTINCT FROM 'string'
          OR (p->>'productId') !~ '^[A-Za-z0-9_-]{1,64}$'
          OR jsonb_typeof(p->'name') IS DISTINCT FROM 'string'
          OR btrim(p->>'name') = ''
          OR p->>'currency' IS DISTINCT FROM o.currency::text
          OR jsonb_typeof(p->'quantity') IS DISTINCT FROM 'number'
          OR (p->>'quantity') !~ '^[1-9][0-9]?$'
          OR jsonb_typeof(p->'price') IS DISTINCT FROM 'string'
          OR (p->>'price') !~ '^[0-9]{1,10}[.][0-9]{2}$'
          OR (p->>'price') ~ '^0+[.]00$'
      )
      OR (o.status = 'DELIVERED' AND (
        EXISTS (
          SELECT FROM public."TicketLineReturn" r
          WHERE r."ticketId" = t.id AND (r.quantity IS NULL OR r.quantity <= 0 OR NOT EXISTS (
            SELECT FROM public."AppointmentTicketLine" l
            WHERE l."ticketId" = r."ticketId" AND l.position = r.position
          ))
        ) OR
        t.id IS NULL OR t."appointmentId" IS NOT NULL OR t.currency IS DISTINCT FROM o.currency
        OR t."retailRequestId" IS DISTINCT FROM 'pickup_' || o.id
        OR jsonb_array_length(o.basket) <> (SELECT count(*) FROM public."AppointmentTicketLine" l WHERE l."ticketId" = t.id)
        OR EXISTS (
          SELECT FROM jsonb_array_elements(o.basket) p WHERE NOT EXISTS (
            SELECT FROM public."AppointmentTicketLine" l
            WHERE l."ticketId" = t.id AND l.kind = 'PRODUCT' AND l."referenceId" = p->>'productId'
              AND l.quantity BETWEEN 1 AND 99 AND to_jsonb(l.quantity) = p->'quantity'
              AND l."unitAmountMinor" > 0 AND CASE WHEN jsonb_typeof(p->'price') = 'string' AND (p->>'price') ~ '^[0-9]{1,10}[.][0-9]{2}$'
                THEN (p->>'price')::numeric * 100 END = l."unitAmountMinor"
              AND (SELECT coalesce(sum(r.quantity),0) FROM public."TicketLineReturn" r
                WHERE r."ticketId" = t.id AND r.position = l.position) <= l.quantity
          )
        )
      ))
  ) AS delivery_lines,
  NOT EXISTS (
    SELECT FROM public."AppointmentTicket" t
    WHERE left(t."retailRequestId",7) = 'pickup_' AND NOT EXISTS (
      SELECT FROM orders o WHERE o."ticketId" = t.id AND o."businessId" = t."businessId"
        AND o.status = 'DELIVERED' AND t."retailRequestId" = 'pickup_' || o.id
    )
  ) AS pickup_links;
