ALTER TABLE "MvpPhotoConsent" ADD COLUMN "purpose" VARCHAR(24) NOT NULL DEFAULT 'SELF_ANALYSIS';
ALTER TABLE "MvpPhotoConsent" ADD CONSTRAINT "MvpPhotoConsent_purpose_check"
  CHECK ("purpose" IN ('SELF_ANALYSIS', 'DESIRED_LOOK') AND ("purpose" = 'SELF_ANALYSIS' OR NOT "reusable"));
