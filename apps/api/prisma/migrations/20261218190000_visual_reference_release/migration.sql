-- The curated reference library is intentionally separate from MvpPhoto,
-- personal histories and holdout/evaluation material. No assets are imported.
CREATE TABLE "MvpVisualReferenceRelease" (
    "digest" VARCHAR(64) NOT NULL,
    "area" TEXT NOT NULL,
    "manifest" JSONB NOT NULL,
    "approvedAt" TIMESTAMP(3) NOT NULL,
    "expiresAt" TIMESTAMP(3) NOT NULL,
    "revokedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "MvpVisualReferenceRelease_pkey" PRIMARY KEY ("digest"),
    CONSTRAINT "MvpVisualReferenceRelease_digest_check" CHECK ("digest" ~ '^[a-f0-9]{64}$'),
    CONSTRAINT "MvpVisualReferenceRelease_area_check" CHECK ("area" IN ('HAIR', 'SKIN', 'NAIL')),
    CONSTRAINT "MvpVisualReferenceRelease_dataset_check" CHECK (("manifest"->>'dataset' = 'REFERENCE') IS TRUE),
    CONSTRAINT "MvpVisualReferenceRelease_dates_check" CHECK ("expiresAt" > "approvedAt")
);
ALTER TABLE "MvpPhotoAnalysis" ADD COLUMN "referenceRevision" VARCHAR(64);
