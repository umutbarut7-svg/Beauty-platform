-- Preserve existing plans and add an independently consented nail area.
ALTER TABLE "PrivateCarePlan" DROP CONSTRAINT "PrivateCarePlan_area_check",
  ADD CONSTRAINT "PrivateCarePlan_area_check" CHECK ("area" IN ('hair', 'skin', 'nail'));
