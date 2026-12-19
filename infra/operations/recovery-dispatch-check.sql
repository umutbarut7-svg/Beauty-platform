-- Candidate schema only. Run on an offline restored copy with full row
-- visibility and workers stopped. Require one row of all true. A missing
-- table, permission error or missing result is not a pass. No release grant.
-- Even an expired access token can carry a refresh token. An unfinished
-- authorization may recreate it. Both tables must be empty across tenants.
SELECT
  NOT pg_catalog.row_security_active('public."ProviderConnection"'::regclass)
    AND NOT EXISTS (SELECT 1 FROM public."ProviderConnection") AS connections_empty,
  NOT pg_catalog.row_security_active('public."ConnectorOAuthAttempt"'::regclass)
    AND NOT EXISTS (SELECT 1 FROM public."ConnectorOAuthAttempt") AS attempts_empty,
  NOT pg_catalog.row_security_active('public."NotificationProviderConfig"'::regclass)
    AND NOT EXISTS (SELECT 1 FROM public."NotificationProviderConfig"
    WHERE enabled IS NOT FALSE OR "secretReference" IS NOT NULL) AS providers_disabled,
  NOT pg_catalog.row_security_active('public."Notification"'::regclass)
    AND NOT EXISTS (SELECT 1 FROM public."Notification"
    WHERE status IS NULL OR status NOT IN ('SENT','DELIVERED','FAILED','CANCELLED','SKIPPED')) AS notifications_idle,
  NOT pg_catalog.row_security_active('public."NotificationDelivery"'::regclass)
    AND NOT EXISTS (SELECT 1 FROM public."NotificationDelivery"
    WHERE status IS NULL OR status NOT IN ('SENT','DELIVERED','FAILED')) AS deliveries_idle,
  NOT pg_catalog.row_security_active('public."CommunicationOutbox"'::regclass)
    AND NOT EXISTS (SELECT 1 FROM public."CommunicationOutbox"
    WHERE status IS DISTINCT FROM 'PROCESSED') AS outbox_idle,
  NOT pg_catalog.row_security_active('public."BackgroundJob"'::regclass)
    AND NOT EXISTS (SELECT 1 FROM public."BackgroundJob"
    WHERE status IS DISTINCT FROM 'SUCCEEDED') AS jobs_idle;
