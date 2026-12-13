ALTER TABLE "User" ADD COLUMN "accountDeletedAt" TIMESTAMP(3);

CREATE TABLE "AccountDeletionRequest" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "requestedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "completedAt" TIMESTAMP(3),
    "completedBy" TEXT,
    "evidenceRef" VARCHAR(80),

    CONSTRAINT "AccountDeletionRequest_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "AccountDeletionRequest_completion_check" CHECK (
        ("completedAt" IS NULL AND "completedBy" IS NULL AND "evidenceRef" IS NULL)
        OR
        ("completedAt" IS NOT NULL AND "completedBy" IS NOT NULL AND "evidenceRef" IS NOT NULL
         AND "completedAt" >= "requestedAt" AND "completedBy" <> "userId")
    ),
    CONSTRAINT "AccountDeletionRequest_userId_fkey" FOREIGN KEY ("userId")
        REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE
);

CREATE UNIQUE INDEX "AccountDeletionRequest_userId_key" ON "AccountDeletionRequest"("userId");
CREATE INDEX "AccountDeletionRequest_completedAt_requestedAt_idx"
    ON "AccountDeletionRequest"("completedAt", "requestedAt");
