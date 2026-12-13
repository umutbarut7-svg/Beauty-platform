-- Internal provider spend ledger. No customer charges, default budget, or activation.
CREATE TYPE "AIProviderCallState" AS ENUM ('RESERVED','DISPATCHED','SETTLED','UNKNOWN','CANCELLED');
CREATE TABLE "AIProviderBudget" (
  "provider" TEXT PRIMARY KEY,
  "currency" CHAR(3) NOT NULL,
  "limitMicroMinor" BIGINT NOT NULL CHECK ("limitMicroMinor" >= 0),
  "enabled" BOOLEAN NOT NULL DEFAULT false,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CHECK ("currency" ~ '^[A-Z]{3}$')
);
CREATE TABLE "AIProviderCall" (
  "id" TEXT PRIMARY KEY,
  "eventId" VARCHAR(128) NOT NULL UNIQUE,
  "provider" TEXT NOT NULL REFERENCES "AIProviderBudget"("provider") ON DELETE RESTRICT ON UPDATE CASCADE,
  "model" TEXT NOT NULL,
  "configurationId" TEXT NOT NULL REFERENCES "AICostConfiguration"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  "businessId" TEXT REFERENCES "Business"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  "actorKey" VARCHAR(64) NOT NULL,
  "currency" CHAR(3) NOT NULL,
  "state" "AIProviderCallState" NOT NULL DEFAULT 'RESERVED',
  "inputPerMillionMinor" BIGINT NOT NULL CHECK ("inputPerMillionMinor" >= 0),
  "outputPerMillionMinor" BIGINT NOT NULL CHECK ("outputPerMillionMinor" >= 0),
  "estimatedMicroMinor" BIGINT NOT NULL CHECK ("estimatedMicroMinor" > 0),
  "actualMicroMinor" BIGINT,
  "inputTokens" BIGINT,
  "outputTokens" BIGINT,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "AIProviderCall_scope_check" CHECK ("actorKey" ~ '^[a-f0-9]{64}$' AND "currency" ~ '^[A-Z]{3}$'),
  CONSTRAINT "AIProviderCall_usage_check" CHECK (
    ("state" = 'SETTLED' AND "inputTokens" IS NOT NULL AND "outputTokens" IS NOT NULL
      AND "actualMicroMinor" IS NOT NULL AND "inputTokens" >= 0 AND "outputTokens" >= 0
      AND "actualMicroMinor"::numeric = "inputTokens"::numeric * "inputPerMillionMinor"::numeric
        + "outputTokens"::numeric * "outputPerMillionMinor"::numeric)
    OR ("state" <> 'SETTLED' AND "inputTokens" IS NULL AND "outputTokens" IS NULL AND "actualMicroMinor" IS NULL)
  )
);
CREATE INDEX "AIProviderCall_provider_state_idx" ON "AIProviderCall"("provider","state");
CREATE INDEX "AIProviderCall_businessId_createdAt_idx" ON "AIProviderCall"("businessId","createdAt");
CREATE INDEX "AIProviderCall_actorKey_createdAt_idx" ON "AIProviderCall"("actorKey","createdAt");
