ALTER TABLE "MvpDesiredLookDraft"
  ADD COLUMN "comparisonStatus" VARCHAR(16),
  ADD COLUMN "comparisonRequestId" VARCHAR(64),
  ADD COLUMN "comparisonPolicyVersion" VARCHAR(100),
  ADD COLUMN "comparisonNoticeHash" VARCHAR(64),
  ADD COLUMN "comparisonAcceptedAt" TIMESTAMP(3),
  ADD COLUMN "comparisonExpiresAt" TIMESTAMP(3),
  ADD COLUMN "comparisonOutput" JSONB,
  ADD COLUMN "comparisonProvider" VARCHAR(24),
  ADD COLUMN "comparisonModel" VARCHAR(128);
ALTER TABLE "MvpDesiredLookDraft" ADD CONSTRAINT "MvpDesiredLookDraft_comparison_scope_check"
CHECK (
  ("comparisonStatus" IS NULL AND "comparisonRequestId" IS NULL AND "comparisonPolicyVersion" IS NULL
    AND "comparisonNoticeHash" IS NULL AND "comparisonAcceptedAt" IS NULL AND "comparisonExpiresAt" IS NULL
    AND "comparisonOutput" IS NULL AND "comparisonProvider" IS NULL AND "comparisonModel" IS NULL)
  OR
  ("comparisonStatus" IS NOT NULL AND "comparisonStatus" IN ('RUNNING','READY','FAILED','EXPIRED','REVOKED')
    AND "comparisonRequestId" IS NOT NULL AND "comparisonRequestId" ~ '^[0-9a-f]{64}$'
    AND "comparisonPolicyVersion" IS NOT NULL AND "comparisonNoticeHash" IS NOT NULL AND "comparisonNoticeHash" ~ '^[0-9a-f]{64}$'
    AND "comparisonAcceptedAt" IS NOT NULL AND "comparisonExpiresAt" IS NOT NULL
    AND "comparisonExpiresAt" > "comparisonAcceptedAt" AND "comparisonExpiresAt" <= "expiresAt"
    AND (
      ("comparisonStatus" = 'READY' AND "comparisonOutput" IS NOT NULL AND jsonb_typeof("comparisonOutput") = 'object'
        AND "comparisonProvider" IS NOT NULL AND "comparisonProvider" = 'OPENAI' AND "comparisonModel" IS NOT NULL)
      OR ("comparisonStatus" <> 'READY' AND "comparisonOutput" IS NULL AND "comparisonProvider" IS NULL AND "comparisonModel" IS NULL)
    )
  )
);
CREATE INDEX "MvpDesiredLookDraft_comparisonExpiresAt_idx" ON "MvpDesiredLookDraft"("comparisonExpiresAt");
-- Link-scope validation is required for every insert and any change of the
-- association itself. A metadata-only expiry scrub must remain possible when
-- the link expires during a worker sweep.
DROP TRIGGER "MvpDesiredLookDraft_validate_scope" ON "MvpDesiredLookDraft";
CREATE TRIGGER "MvpDesiredLookDraft_validate_scope"
BEFORE INSERT OR UPDATE OF "ownerId", "sessionId", "targetPhotoId", "attempts", "expiresAt"
ON "MvpDesiredLookDraft"
FOR EACH ROW EXECUTE FUNCTION "orzell_validate_desired_look_draft"();
