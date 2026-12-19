CREATE TABLE "VisualExpertShare" (
  "id" TEXT NOT NULL,
  "ownerId" TEXT NOT NULL,
  "analysisId" TEXT NOT NULL,
  "businessId" TEXT NOT NULL,
  "appointmentId" TEXT NOT NULL,
  "expertUserId" TEXT NOT NULL,
  "recipientKey" VARCHAR(64) NOT NULL,
  "recipientName" VARCHAR(200) NOT NULL,
  "area" VARCHAR(16) NOT NULL,
  "sourceAttempt" INTEGER NOT NULL,
  "sourceHash" VARCHAR(64) NOT NULL,
  "policyVersion" VARCHAR(100) NOT NULL,
  "noticeHash" VARCHAR(64) NOT NULL,
  "requestId" VARCHAR(64) NOT NULL,
  "acceptedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "expiresAt" TIMESTAMP(3) NOT NULL,
  "revokedAt" TIMESTAMP(3),
  CONSTRAINT "VisualExpertShare_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "VisualExpertShare_scope_check" CHECK (
    "ownerId" <> "expertUserId" AND "area" IN ('HAIR','SKIN','NAIL')
    AND "recipientKey" ~ '^[0-9a-f]{64}$' AND length(btrim("recipientName")) > 0
    AND "sourceAttempt" BETWEEN 1 AND 3 AND "sourceHash" ~ '^[0-9a-f]{64}$'
    AND "noticeHash" ~ '^[0-9a-f]{64}$' AND "expiresAt" > "acceptedAt"
    AND ("revokedAt" IS NULL OR "revokedAt" >= "acceptedAt")
  ),
  CONSTRAINT "VisualExpertShare_ownerId_analysisId_fkey" FOREIGN KEY ("ownerId", "analysisId") REFERENCES "MvpPhotoAnalysis"("ownerId", "id") ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT "VisualExpertShare_businessId_appointmentId_fkey" FOREIGN KEY ("businessId", "appointmentId") REFERENCES "Appointment"("businessId", "id") ON DELETE CASCADE ON UPDATE CASCADE
);
CREATE UNIQUE INDEX "VisualExpertShare_ownerId_requestId_key" ON "VisualExpertShare"("ownerId", "requestId");
CREATE INDEX "VisualExpertShare_ownerId_acceptedAt_id_idx" ON "VisualExpertShare"("ownerId", "acceptedAt", "id");
CREATE INDEX "VisualExpertShare_businessId_appointmentId_expertUserId_idx" ON "VisualExpertShare"("businessId", "appointmentId", "expertUserId");
CREATE INDEX "VisualExpertShare_expiresAt_idx" ON "VisualExpertShare"("expiresAt");

CREATE TABLE "VisualExpertReview" (
  "id" TEXT NOT NULL,
  "shareId" TEXT NOT NULL,
  "ordinal" INTEGER NOT NULL,
  "kind" VARCHAR(24) NOT NULL,
  "note" VARCHAR(1000) NOT NULL,
  "requestId" VARCHAR(64) NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "VisualExpertReview_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "VisualExpertReview_kind_check" CHECK (
    "ordinal" BETWEEN 1 AND 30 AND "kind" IN ('REVIEWED', 'CORRECTION', 'RECOMMENDATION', 'APPROVED')
    AND length(btrim("note")) > 0
  ),
  CONSTRAINT "VisualExpertReview_shareId_fkey" FOREIGN KEY ("shareId") REFERENCES "VisualExpertShare"("id") ON DELETE CASCADE ON UPDATE CASCADE
);
CREATE UNIQUE INDEX "VisualExpertReview_shareId_ordinal_key" ON "VisualExpertReview"("shareId", "ordinal");
CREATE UNIQUE INDEX "VisualExpertReview_shareId_requestId_key" ON "VisualExpertReview"("shareId", "requestId");

-- Source privacy lifecycle is enforced in the database, including offline
-- restore quarantine and account withdrawal. No duplicated private report.
CREATE FUNCTION "orzell_clear_expert_shares_on_analysis"() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  IF NEW."status" <> 'PLAN' OR NEW."attempts" <> OLD."attempts"
    OR NEW."output" IS DISTINCT FROM OLD."output" THEN
    DELETE FROM "VisualExpertShare" WHERE "ownerId" = NEW."ownerId" AND "analysisId" = NEW."id";
  END IF;
  RETURN NEW;
END;
$$;
CREATE TRIGGER "MvpPhotoAnalysis_clear_expert_shares"
AFTER UPDATE OF "status", "attempts", "output" ON "MvpPhotoAnalysis"
FOR EACH ROW EXECUTE FUNCTION "orzell_clear_expert_shares_on_analysis"();

CREATE FUNCTION "orzell_clear_expert_shares_on_photo"() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  IF NEW."revokedAt" IS NOT NULL OR NEW."deletedAt" IS NOT NULL THEN
    DELETE FROM "VisualExpertShare" e USING "MvpPhotoAnalysis" a
      WHERE e."ownerId" = NEW."ownerId" AND a."ownerId" = e."ownerId"
      AND a."id" = e."analysisId" AND a."photoId" = NEW."id";
  END IF;
  RETURN NEW;
END;
$$;
CREATE TRIGGER "MvpPhoto_clear_expert_shares"
AFTER UPDATE OF "revokedAt", "deletedAt" ON "MvpPhoto"
FOR EACH ROW EXECUTE FUNCTION "orzell_clear_expert_shares_on_photo"();

CREATE FUNCTION "orzell_clear_expert_shares_on_consent"() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  IF NEW."revokedAt" IS NOT NULL THEN
    DELETE FROM "VisualExpertShare" e USING "MvpPhotoAnalysis" a, "MvpPhoto" p
      WHERE e."ownerId" = NEW."ownerId" AND a."ownerId" = e."ownerId"
      AND a."id" = e."analysisId" AND p."ownerId" = a."ownerId"
      AND p."id" = a."photoId" AND p."consentId" = NEW."id";
  END IF;
  RETURN NEW;
END;
$$;
CREATE TRIGGER "MvpPhotoConsent_clear_expert_shares"
AFTER UPDATE OF "revokedAt" ON "MvpPhotoConsent"
FOR EACH ROW EXECUTE FUNCTION "orzell_clear_expert_shares_on_consent"();

-- A grant cannot point at a different customer's booking or at an expired /
-- target-image report, even if the application fails to scope an insert.
CREATE FUNCTION "orzell_validate_expert_share"() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM "MvpPhotoAnalysis" a
    JOIN "MvpPhoto" p ON p."ownerId" = a."ownerId" AND p."id" = a."photoId"
    JOIN "MvpPhotoConsent" c ON c."ownerId" = p."ownerId" AND c."id" = p."consentId"
    JOIN "Appointment" v ON v."businessId" = NEW."businessId" AND v."id" = NEW."appointmentId"
    JOIN "Customer" u ON u."id" = v."customerId" AND u."userId" = NEW."ownerId"
    JOIN "BusinessMember" m ON m."businessId" = v."businessId" AND m."userId" = NEW."expertUserId"
    LEFT JOIN "Staff" s ON s."businessId" = v."businessId" AND s."id" = v."staffId"
    WHERE a."ownerId" = NEW."ownerId" AND a."id" = NEW."analysisId"
      AND a."status" = 'PLAN' AND a."provider" = 'OPENAI' AND a."model" IS NOT NULL
      AND a."output" IS NOT NULL AND a."attempts" = NEW."sourceAttempt"
      AND p."revokedAt" IS NULL AND p."deletedAt" IS NULL
      AND c."revokedAt" IS NULL AND c."purpose" = 'SELF_ANALYSIS' AND c."area" = NEW."area"
      AND NEW."expiresAt" > CURRENT_TIMESTAMP
      AND NEW."expiresAt" <= LEAST(a."expiresAt", p."expiresAt", c."expiresAt")
      AND v."status" IN ('CONFIRMED','CHECKED_IN','IN_PROGRESS','COMPLETED')
      AND s."userId" = NEW."expertUserId" AND s."isActive"
      AND (v."staffMemberId" IS NULL OR v."staffMemberId" = m."id")
  ) THEN
    RAISE EXCEPTION 'Invalid expert share scope' USING ERRCODE = '23514';
  END IF;
  RETURN NEW;
END;
$$;
CREATE TRIGGER "VisualExpertShare_validate_scope"
BEFORE INSERT ON "VisualExpertShare"
FOR EACH ROW EXECUTE FUNCTION "orzell_validate_expert_share"();

-- No review is edited in place. A corrected opinion is another append.
CREATE FUNCTION "orzell_immutable_expert_review"() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  RAISE EXCEPTION 'Expert review is append only' USING ERRCODE = '23514';
END;
$$;
CREATE TRIGGER "VisualExpertReview_immutable"
BEFORE UPDATE ON "VisualExpertReview"
FOR EACH ROW EXECUTE FUNCTION "orzell_immutable_expert_review"();

-- A withdrawal does not change the original report or its owner's history.
-- A later grant requires a new explicit consent, never reactivating this row.
CREATE FUNCTION "orzell_immutable_expert_share"() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  IF (to_jsonb(NEW) - 'revokedAt') IS DISTINCT FROM (to_jsonb(OLD) - 'revokedAt')
    OR (OLD."revokedAt" IS NOT NULL AND NEW."revokedAt" IS DISTINCT FROM OLD."revokedAt") THEN
    RAISE EXCEPTION 'Expert share scope is immutable' USING ERRCODE = '23514';
  END IF;
  RETURN NEW;
END;
$$;
CREATE TRIGGER "VisualExpertShare_immutable"
BEFORE UPDATE ON "VisualExpertShare"
FOR EACH ROW EXECUTE FUNCTION "orzell_immutable_expert_share"();

CREATE FUNCTION "orzell_validate_expert_review"() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM "VisualExpertShare" e
      WHERE e."id" = NEW."shareId" AND e."revokedAt" IS NULL
        AND e."expiresAt" > clock_timestamp()
  ) THEN
    RAISE EXCEPTION 'Expert share unavailable' USING ERRCODE = '23514';
  END IF;
  RETURN NEW;
END;
$$;
CREATE TRIGGER "VisualExpertReview_validate_scope"
BEFORE INSERT ON "VisualExpertReview"
FOR EACH ROW EXECUTE FUNCTION "orzell_validate_expert_review"();

-- Reassigning or cancelling a booking closes the old permission permanently.
-- Reassigning the original expert later must not reactivate the grant.
CREATE FUNCTION "orzell_withdraw_expert_share_on_appointment"() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  IF NEW."staffId" IS DISTINCT FROM OLD."staffId"
    OR NEW."staffMemberId" IS DISTINCT FROM OLD."staffMemberId"
    OR NEW."customerId" IS DISTINCT FROM OLD."customerId"
    OR NEW."serviceId" IS DISTINCT FROM OLD."serviceId"
    OR NEW."status" NOT IN ('CONFIRMED','CHECKED_IN','IN_PROGRESS','COMPLETED') THEN
    UPDATE "VisualExpertShare" SET "revokedAt" = clock_timestamp()
      WHERE "businessId" = OLD."businessId" AND "appointmentId" = OLD."id" AND "revokedAt" IS NULL;
  END IF;
  RETURN NEW;
END;
$$;
CREATE TRIGGER "Appointment_withdraw_expert_share"
AFTER UPDATE OF "staffId", "staffMemberId", "customerId", "serviceId", "status" ON "Appointment"
FOR EACH ROW EXECUTE FUNCTION "orzell_withdraw_expert_share_on_appointment"();

CREATE FUNCTION "orzell_withdraw_expert_share_on_staff"() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  IF NEW."userId" IS DISTINCT FROM OLD."userId" OR NOT NEW."isActive" THEN
    UPDATE "VisualExpertShare" e SET "revokedAt" = clock_timestamp()
      FROM "Appointment" v
      WHERE e."businessId" = OLD."businessId" AND v."businessId" = e."businessId"
      AND v."id" = e."appointmentId" AND v."staffId" = OLD."id" AND e."revokedAt" IS NULL;
  END IF;
  RETURN NEW;
END;
$$;
CREATE TRIGGER "Staff_withdraw_expert_share"
AFTER UPDATE OF "userId", "isActive" ON "Staff"
FOR EACH ROW EXECUTE FUNCTION "orzell_withdraw_expert_share_on_staff"();

CREATE FUNCTION "orzell_withdraw_expert_share_on_member"() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  UPDATE "VisualExpertShare" SET "revokedAt" = clock_timestamp()
    WHERE "businessId" = OLD."businessId" AND "expertUserId" = OLD."userId" AND "revokedAt" IS NULL;
  RETURN OLD;
END;
$$;
CREATE TRIGGER "BusinessMember_withdraw_expert_share"
AFTER DELETE ON "BusinessMember"
FOR EACH ROW EXECUTE FUNCTION "orzell_withdraw_expert_share_on_member"();
