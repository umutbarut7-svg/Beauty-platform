CREATE UNIQUE INDEX "GrowthCampaign_businessId_id_key"
ON "GrowthCampaign"("businessId", "id");

CREATE TABLE "GrowthCampaignReference" (
  "tokenHash" CHAR(64) NOT NULL,
  "businessId" TEXT NOT NULL,
  "campaignId" TEXT NOT NULL,
  "serviceId" TEXT NOT NULL,
  "expiresAt" TIMESTAMP(3) NOT NULL,
  "revokedAt" TIMESTAMP(3),
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "GrowthCampaignReference_pkey" PRIMARY KEY ("tokenHash"),
  CONSTRAINT "GrowthCampaignReference_expiry_check" CHECK ("expiresAt" > "createdAt"),
  CONSTRAINT "GrowthCampaignReference_hash_check" CHECK ("tokenHash" ~ '^[0-9a-f]{64}$')
);

CREATE INDEX "GrowthCampaignReference_businessId_campaignId_expiresAt_idx"
ON "GrowthCampaignReference"("businessId", "campaignId", "expiresAt");

CREATE INDEX "GrowthCampaignReference_expiresAt_idx"
ON "GrowthCampaignReference"("expiresAt");

ALTER TABLE "GrowthCampaignReference"
ADD CONSTRAINT "GrowthCampaignReference_businessId_campaignId_fkey"
FOREIGN KEY ("businessId", "campaignId")
REFERENCES "GrowthCampaign"("businessId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "GrowthCampaignReference"
ADD CONSTRAINT "GrowthCampaignReference_businessId_serviceId_fkey"
FOREIGN KEY ("businessId", "serviceId")
REFERENCES "Service"("businessId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;
