-- Existing private avatars and portfolios remain unchanged and unpublished as portraits.
ALTER TABLE "Staff"
  ADD COLUMN "publicAvatarUrl" VARCHAR(300),
  ADD COLUMN "publicAvatarApprovedAt" TIMESTAMP(3),
  ADD COLUMN "publicAvatarApprovedBy" TEXT,
  ADD CONSTRAINT "Staff_public_avatar_approval" CHECK (
    ("publicAvatarUrl" IS NULL AND "publicAvatarApprovedAt" IS NULL AND "publicAvatarApprovedBy" IS NULL)
    OR ("publicAvatarUrl" IS NOT NULL AND "publicAvatarApprovedAt" IS NOT NULL AND "publicAvatarApprovedBy" IS NOT NULL)
  );
