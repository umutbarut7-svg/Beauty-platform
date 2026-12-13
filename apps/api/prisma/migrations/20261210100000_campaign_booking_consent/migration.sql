CREATE TABLE "GrowthCampaignBooking" (
  "appointmentId" TEXT NOT NULL,
  "businessId" TEXT NOT NULL,
  "campaignId" TEXT NOT NULL,
  "consentVersion" TEXT NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "GrowthCampaignBooking_pkey" PRIMARY KEY ("appointmentId"),
  CONSTRAINT "GrowthCampaignBooking_consent_check" CHECK ("consentVersion" = 'CAMPAIGN_MEASUREMENT_V1'),
  CONSTRAINT "GrowthCampaignBooking_businessId_appointmentId_fkey" FOREIGN KEY ("businessId","appointmentId") REFERENCES "Appointment"("businessId","id") ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT "GrowthCampaignBooking_businessId_campaignId_fkey" FOREIGN KEY ("businessId","campaignId") REFERENCES "GrowthCampaign"("businessId","id") ON DELETE RESTRICT ON UPDATE CASCADE
);
CREATE UNIQUE INDEX "GrowthCampaignBooking_businessId_appointmentId_key" ON "GrowthCampaignBooking"("businessId","appointmentId");
CREATE INDEX "GrowthCampaignBooking_businessId_campaignId_createdAt_idx" ON "GrowthCampaignBooking"("businessId","campaignId","createdAt");
