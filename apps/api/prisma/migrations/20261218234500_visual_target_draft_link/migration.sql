CREATE UNIQUE INDEX "MvpPhotoAnalysis_ownerId_id_key" ON "MvpPhotoAnalysis"("ownerId", "id");
CREATE TABLE "MvpDesiredLookDraft" (
  "ownerId" TEXT NOT NULL,
  "sessionId" TEXT NOT NULL,
  "targetPhotoId" TEXT NOT NULL,
  "attempts" INTEGER NOT NULL,
  "expiresAt" TIMESTAMP(3) NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "MvpDesiredLookDraft_pkey" PRIMARY KEY ("ownerId", "sessionId"),
  CONSTRAINT "MvpDesiredLookDraft_attempt_check" CHECK ("attempts" BETWEEN 1 AND 3),
  CONSTRAINT "MvpDesiredLookDraft_ownerId_sessionId_fkey" FOREIGN KEY ("ownerId", "sessionId") REFERENCES "MvpPhotoAnalysis"("ownerId", "id") ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT "MvpDesiredLookDraft_ownerId_targetPhotoId_fkey" FOREIGN KEY ("ownerId", "targetPhotoId") REFERENCES "MvpPhoto"("ownerId", "id") ON DELETE CASCADE ON UPDATE CASCADE
);
CREATE UNIQUE INDEX "MvpDesiredLookDraft_ownerId_targetPhotoId_key" ON "MvpDesiredLookDraft"("ownerId", "targetPhotoId");
CREATE INDEX "MvpDesiredLookDraft_expiresAt_idx" ON "MvpDesiredLookDraft"("expiresAt");
-- Revocation, account deletion, worker expiry, and existing offline quarantine
-- automatically remove these private associations without editing pinned scripts.
CREATE FUNCTION "orzell_clear_desired_look_on_photo_revocation"() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  IF NEW."revokedAt" IS NOT NULL OR NEW."deletedAt" IS NOT NULL THEN
    DELETE FROM "MvpDesiredLookDraft" WHERE "ownerId" = NEW."ownerId" AND "targetPhotoId" = NEW."id";
    DELETE FROM "MvpDesiredLookDraft" d USING "MvpPhotoAnalysis" a
      WHERE d."ownerId" = NEW."ownerId" AND a."ownerId" = d."ownerId"
        AND a."id" = d."sessionId" AND a."photoId" = NEW."id";
  END IF;
  RETURN NEW;
END;
$$;
CREATE TRIGGER "MvpPhoto_clear_desired_look"
AFTER UPDATE OF "revokedAt", "deletedAt" ON "MvpPhoto"
FOR EACH ROW EXECUTE FUNCTION "orzell_clear_desired_look_on_photo_revocation"();
CREATE FUNCTION "orzell_clear_desired_look_on_session_change"() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  IF NEW."status" <> 'PLAN' OR NEW."attempts" <> OLD."attempts" THEN
    DELETE FROM "MvpDesiredLookDraft" WHERE "ownerId" = NEW."ownerId" AND "sessionId" = NEW."id";
  END IF;
  RETURN NEW;
END;
$$;
CREATE TRIGGER "MvpPhotoAnalysis_clear_desired_look"
AFTER UPDATE OF "status", "attempts" ON "MvpPhotoAnalysis"
FOR EACH ROW EXECUTE FUNCTION "orzell_clear_desired_look_on_session_change"();
-- A target is distinct from self-analysis, even if a caller bypasses the
-- application service. Only the same owner's live, same-area report and target
-- photo can form a bounded association.
CREATE FUNCTION "orzell_validate_desired_look_draft"() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM "MvpPhotoAnalysis" a
    JOIN "MvpPhoto" s ON s."id" = a."photoId" AND s."ownerId" = a."ownerId"
    JOIN "MvpPhotoConsent" sc ON sc."id" = s."consentId" AND sc."ownerId" = s."ownerId"
    JOIN "MvpPhoto" t ON t."id" = NEW."targetPhotoId" AND t."ownerId" = NEW."ownerId"
    JOIN "MvpPhotoConsent" tc ON tc."id" = t."consentId" AND tc."ownerId" = t."ownerId"
    WHERE a."id" = NEW."sessionId" AND a."ownerId" = NEW."ownerId"
      AND a."status" = 'PLAN' AND a."attempts" = NEW."attempts"
      AND a."provider" = 'OPENAI' AND a."model" IS NOT NULL
      AND sc."purpose" = 'SELF_ANALYSIS' AND tc."purpose" = 'DESIRED_LOOK'
      AND sc."area" = tc."area" AND s."id" <> t."id"
      AND s."revokedAt" IS NULL AND s."deletedAt" IS NULL
      AND t."revokedAt" IS NULL AND t."deletedAt" IS NULL
      AND sc."revokedAt" IS NULL AND tc."revokedAt" IS NULL
      AND NEW."expiresAt" > CURRENT_TIMESTAMP
      AND NEW."expiresAt" <= LEAST(a."expiresAt", s."expiresAt", t."expiresAt", sc."expiresAt", tc."expiresAt")
  ) THEN
    RAISE EXCEPTION 'Invalid desired look draft scope' USING ERRCODE = '23514';
  END IF;
  RETURN NEW;
END;
$$;
CREATE TRIGGER "MvpDesiredLookDraft_validate_scope"
BEFORE INSERT OR UPDATE ON "MvpDesiredLookDraft"
FOR EACH ROW EXECUTE FUNCTION "orzell_validate_desired_look_draft"();
CREATE FUNCTION "orzell_clear_desired_look_on_consent_revocation"() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  IF NEW."revokedAt" IS NOT NULL THEN
    DELETE FROM "MvpDesiredLookDraft" d USING "MvpPhoto" p
      WHERE d."ownerId" = NEW."ownerId" AND p."ownerId" = d."ownerId"
        AND p."id" = d."targetPhotoId" AND p."consentId" = NEW."id";
    DELETE FROM "MvpDesiredLookDraft" d USING "MvpPhotoAnalysis" a, "MvpPhoto" p
      WHERE d."ownerId" = NEW."ownerId" AND a."ownerId" = d."ownerId"
        AND a."id" = d."sessionId" AND p."ownerId" = a."ownerId"
        AND p."id" = a."photoId" AND p."consentId" = NEW."id";
  END IF;
  RETURN NEW;
END;
$$;
CREATE TRIGGER "MvpPhotoConsent_clear_desired_look"
AFTER UPDATE OF "revokedAt" ON "MvpPhotoConsent"
FOR EACH ROW EXECUTE FUNCTION "orzell_clear_desired_look_on_consent_revocation"();
