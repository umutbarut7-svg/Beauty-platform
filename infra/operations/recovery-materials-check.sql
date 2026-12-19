-- Offline candidate for a restored current-schema database with writers stopped.
-- Require one row, all true. A query error or missing result blocks acceptance.
WITH revisions AS (
  SELECT c.*, o.response AS receipt,
    row_number() OVER w AS seq,
    lag(c."operationId") OVER w AS prior,
    first_value(c."previousOperationId") OVER w AS root
  FROM public."AppointmentMaterialCorrection" c
  LEFT JOIN public."InventoryOperation" o
    ON (o."businessId", o.id) = (c."businessId", c."operationId")
  WINDOW w AS (PARTITION BY c."businessId", c."appointmentId" ORDER BY c.revision)
), deltas AS (
  SELECT m.*, o.response AS child
  FROM public."InventoryMovement" m
  LEFT JOIN public."InventoryOperation" o
    ON (o."businessId", o.id) = (m."businessId", m."operationId")
  WHERE m."correctionOperationId" IS NOT NULL OR m."originalMovementId" IS NOT NULL
), changes AS (
  SELECT d.*, r.revision, r.receipt, original.quantity AS initial,
    original."unitCost" AS cost, original."costCurrency" AS currency,
    sum(CASE WHEN d.direction = 'OUT' THEN d.quantity ELSE -d.quantity END)
      OVER (PARTITION BY d."businessId", d."originalMovementId" ORDER BY r.revision) AS adjustment
  FROM deltas d
  LEFT JOIN revisions r ON (r."businessId", r."appointmentId", r."operationId") =
    (d."businessId", d."appointmentId", d."correctionOperationId")
  LEFT JOIN public."InventoryMovement" original
    ON (original."businessId", original."appointmentId", original."productId", original.id) =
       (d."businessId", d."appointmentId", d."productId", d."originalMovementId")
    AND original."originalMovementId" IS NULL AND original."correctionOperationId" IS NULL
    AND original.direction = 'OUT'
)
SELECT NOT (
  row_security_active('public."AppointmentMaterialCorrection"'::regclass) OR
  row_security_active('public."InventoryOperation"'::regclass) OR
  row_security_active('public."InventoryMovement"'::regclass) OR
  row_security_active('public."Appointment"'::regclass)
) AS full_visibility,
NOT EXISTS (
  SELECT FROM revisions r
  LEFT JOIN public."InventoryOperation" base ON base.id = r.root AND base."businessId" = r."businessId"
  WHERE r.seq <> r.revision OR (r.seq > 1 AND r.prior IS DISTINCT FROM r."previousOperationId")
    OR NOT EXISTS (SELECT FROM public."Appointment" a WHERE a.id = r."appointmentId" AND a."businessId" = r."businessId")
    OR base.response->>'kind' IS DISTINCT FROM 'APPOINTMENT_CONSUMPTION'
    OR base.response->>'appointmentId' IS DISTINCT FROM r."appointmentId"
    OR r.receipt->>'kind' IS DISTINCT FROM 'APPOINTMENT_CONSUMPTION_CORRECTION'
    OR r.receipt->>'businessId' IS DISTINCT FROM r."businessId"
    OR r.receipt->>'appointmentId' IS DISTINCT FROM r."appointmentId"
    OR r.receipt->>'operationId' IS DISTINCT FROM r."operationId"
    OR r.receipt->>'originalOperationId' IS DISTINCT FROM r.root
    OR r.receipt->>'previousOperationId' IS DISTINCT FROM r."previousOperationId"
    OR r.receipt->'revision' IS DISTINCT FROM to_jsonb(r.revision)
    OR jsonb_array_length(r.receipt->'lines') IS NOT DISTINCT FROM 0
    OR jsonb_array_length(r.receipt->'lines') IS DISTINCT FROM
      (SELECT count(*) FROM deltas d WHERE d."businessId" = r."businessId" AND d."correctionOperationId" = r."operationId")
) AND NOT EXISTS (
  SELECT FROM public."InventoryOperation" o
  WHERE (o.response->>'kind' = 'APPOINTMENT_CONSUMPTION_CORRECTION' AND NOT EXISTS
      (SELECT FROM revisions r WHERE r."businessId" = o."businessId" AND r."operationId" = o.id))
    OR (o.response->>'kind' = 'APPOINTMENT_MATERIAL_CORRECTION' AND NOT EXISTS
      (SELECT FROM deltas d WHERE d."businessId" = o."businessId" AND d."operationId" = o.id))
) AS revision_chain,
NOT EXISTS (
  SELECT FROM changes d
  WHERE d.revision IS NULL OR d.initial IS NULL OR d.quantity <= 0 OR d.initial + d.adjustment < 0
    OR d."unitCost" IS DISTINCT FROM d.cost OR d."costCurrency" IS DISTINCT FROM d.currency
    OR d.child->>'kind' IS DISTINCT FROM 'APPOINTMENT_MATERIAL_CORRECTION'
    OR d.child->>'movementId' IS DISTINCT FROM d.id
    OR d.child->>'correctionOperationId' IS DISTINCT FROM d."correctionOperationId"
    OR d.child->>'originalMovementId' IS DISTINCT FROM d."originalMovementId"
    OR d.child->>'appointmentId' IS DISTINCT FROM d."appointmentId"
    OR d.child->>'productId' IS DISTINCT FROM d."productId"
    OR d.child->>'direction' IS DISTINCT FROM d.direction::text
    OR (d.child->>'difference')::numeric IS DISTINCT FROM d.quantity
    OR (d.child->>'after')::numeric IS DISTINCT FROM d.initial + d.adjustment
    OR (d.child->>'before')::numeric IS DISTINCT FROM
      d.initial + d.adjustment + CASE WHEN d.direction = 'OUT' THEN -d.quantity ELSE d.quantity END
    OR NOT EXISTS (
      SELECT FROM jsonb_array_elements(d.receipt->'lines') l
      WHERE l->>'correctionMovementId' = d.id AND l->>'movementId' = d."originalMovementId"
        AND l->>'productId' = d."productId" AND l->>'direction' = d.direction::text
        AND (l->>'difference')::numeric = d.quantity AND (l->>'after')::numeric = d.initial + d.adjustment
        AND l->>'before' = d.child->>'before'
    )
    OR NOT EXISTS (
      SELECT FROM jsonb_array_elements(d.receipt->'items') i
      WHERE i->>'movementId' = d."originalMovementId" AND (i->>'quantity')::numeric = d.initial + d.adjustment
    )
) AS movement_costs;
