ALTER TABLE "CustomerResultDemand" ADD COLUMN "autoCheckAt" TIMESTAMP(3),
    ADD COLUMN "autoCheckAttempts" INTEGER NOT NULL DEFAULT 0,
    ADD COLUMN "matchNoticeAt" TIMESTAMP(3);
CREATE INDEX "CustomerResultDemand_autoCheckAt_idx" ON "CustomerResultDemand"("autoCheckAt");
