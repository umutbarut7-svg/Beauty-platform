CREATE TABLE "AICostReceipt" (
    "id" TEXT NOT NULL,
    "businessId" TEXT NOT NULL,
    "eventId" TEXT NOT NULL,
    "configurationId" TEXT NOT NULL,
    "currency" CHAR(3) NOT NULL,
    "inputTokens" BIGINT NOT NULL,
    "outputTokens" BIGINT NOT NULL,
    "toolExecutions" BIGINT NOT NULL,
    "inputPerMillionMinor" BIGINT NOT NULL,
    "outputPerMillionMinor" BIGINT NOT NULL,
    "toolExecutionMinor" BIGINT NOT NULL,
    "costMicroMinor" BIGINT NOT NULL,
    "occurredAt" TIMESTAMP(3) NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "AICostReceipt_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "AICostReceipt_nonnegative_check" CHECK (
        "inputTokens" >= 0 AND "outputTokens" >= 0 AND "toolExecutions" >= 0
        AND "inputPerMillionMinor" >= 0 AND "outputPerMillionMinor" >= 0
        AND "toolExecutionMinor" >= 0 AND "costMicroMinor" >= 0
    ),
    CONSTRAINT "AICostReceipt_exact_cost_check" CHECK (
        "costMicroMinor"::numeric =
        "inputTokens"::numeric * "inputPerMillionMinor"::numeric
        + "outputTokens"::numeric * "outputPerMillionMinor"::numeric
        + "toolExecutions"::numeric * "toolExecutionMinor"::numeric * 1000000
    )
);
CREATE UNIQUE INDEX "AICostReceipt_businessId_eventId_key" ON "AICostReceipt"("businessId", "eventId");
CREATE INDEX "AICostReceipt_businessId_currency_configurationId_occurredAt_idx" ON "AICostReceipt"("businessId", "currency", "configurationId", "occurredAt");
ALTER TABLE "AICostReceipt" ADD CONSTRAINT "AICostReceipt_businessId_fkey" FOREIGN KEY ("businessId") REFERENCES "Business"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "AICostReceipt" ADD CONSTRAINT "AICostReceipt_configurationId_fkey" FOREIGN KEY ("configurationId") REFERENCES "AICostConfiguration"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
