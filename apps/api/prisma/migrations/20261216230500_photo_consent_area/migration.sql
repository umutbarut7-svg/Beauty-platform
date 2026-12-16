-- Existing visual policy covered hair only. Never infer skin consent.
ALTER TABLE "MvpPhotoConsent" ADD COLUMN "area" VARCHAR(16) NOT NULL DEFAULT 'HAIR',
  ADD CONSTRAINT "MvpPhotoConsent_supported_area" CHECK ("area" = 'HAIR');
