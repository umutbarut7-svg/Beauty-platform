-- A photo belongs to exactly one owner-bound consent and one visual area.
-- Existing HAIR records retain their original scope; no data is re-labelled.
ALTER TABLE "MvpPhotoConsent" DROP CONSTRAINT "MvpPhotoConsent_supported_area",
  ADD CONSTRAINT "MvpPhotoConsent_supported_area" CHECK ("area" IN ('HAIR', 'SKIN', 'NAIL'));
