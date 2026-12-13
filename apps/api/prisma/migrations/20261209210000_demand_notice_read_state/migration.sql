-- Existing notices remain unread until acknowledged. No new external delivery.
ALTER TABLE "CustomerResultDemand" ADD COLUMN "matchNoticeReadAt" TIMESTAMP(3);
ALTER TABLE "CustomerResultDemand" ADD CONSTRAINT "CustomerResultDemand_notice_read_check"
  CHECK ("matchNoticeReadAt" IS NULL OR ("matchNoticeAt" IS NOT NULL AND "matchNoticeReadAt" >= "matchNoticeAt"));
CREATE INDEX "CustomerResultDemand_owner_notice_idx"
  ON "CustomerResultDemand"("ownerId","matchNoticeAt","matchNoticeReadAt");
