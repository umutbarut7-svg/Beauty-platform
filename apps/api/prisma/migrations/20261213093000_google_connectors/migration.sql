CREATE TABLE "ProviderConnection" (
    "businessId" TEXT NOT NULL,
    "provider" TEXT NOT NULL,
    "access" TEXT NOT NULL,
    "refresh" TEXT NOT NULL,
    "expiresAt" TIMESTAMP(3) NOT NULL,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "ProviderConnection_pkey" PRIMARY KEY ("businessId", "provider")
);

CREATE TABLE "ConnectorOAuthAttempt" (
    "stateHash" TEXT NOT NULL,
    "businessId" TEXT NOT NULL,
    "provider" TEXT NOT NULL,
    "actorId" TEXT NOT NULL,
    "sessionId" TEXT NOT NULL,
    "verifier" TEXT NOT NULL,
    "expiresAt" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "ConnectorOAuthAttempt_pkey" PRIMARY KEY ("stateHash")
);

CREATE UNIQUE INDEX "ConnectorOAuthAttempt_businessId_provider_key" ON "ConnectorOAuthAttempt"("businessId", "provider");
CREATE INDEX "ConnectorOAuthAttempt_expiresAt_idx" ON "ConnectorOAuthAttempt"("expiresAt");

ALTER TABLE "ProviderConnection" ADD CONSTRAINT "ProviderConnection_businessId_fkey" FOREIGN KEY ("businessId") REFERENCES "Business"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "ConnectorOAuthAttempt" ADD CONSTRAINT "ConnectorOAuthAttempt_businessId_fkey" FOREIGN KEY ("businessId") REFERENCES "Business"("id") ON DELETE CASCADE ON UPDATE CASCADE;
