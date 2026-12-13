ALTER TABLE "MarketplaceDemandSignal" ADD COLUMN "reviewedAt" TIMESTAMP(3);
CREATE INDEX "MarketplaceDemandSignal_sourceEntityType_sourceEntityId_idx"
    ON "MarketplaceDemandSignal"("sourceEntityType", "sourceEntityId");
