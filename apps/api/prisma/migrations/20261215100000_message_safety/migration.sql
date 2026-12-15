ALTER TABLE "Message" ADD COLUMN "hiddenAt" TIMESTAMP(3);

CREATE TYPE "MessageReportReason" AS ENUM ('HARASSMENT', 'SPAM', 'INAPPROPRIATE', 'OTHER');
CREATE TYPE "MessageReportDecision" AS ENUM ('KEEP', 'HIDE');

CREATE TABLE "CommunicationBlock" (
    "businessId" TEXT NOT NULL,
    "blockerUserId" TEXT NOT NULL,
    "blockedUserId" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "CommunicationBlock_pkey" PRIMARY KEY ("businessId", "blockerUserId", "blockedUserId"),
    CONSTRAINT "CommunicationBlock_distinct_users_check" CHECK ("blockerUserId" <> "blockedUserId"),
    CONSTRAINT "CommunicationBlock_businessId_fkey" FOREIGN KEY ("businessId") REFERENCES "Business"("id") ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT "CommunicationBlock_blockerUserId_fkey" FOREIGN KEY ("blockerUserId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT "CommunicationBlock_blockedUserId_fkey" FOREIGN KEY ("blockedUserId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE
);
CREATE INDEX "CommunicationBlock_businessId_blockedUserId_idx" ON "CommunicationBlock"("businessId", "blockedUserId");

CREATE TABLE "MessageReport" (
    "id" TEXT NOT NULL,
    "businessId" TEXT NOT NULL,
    "messageId" TEXT NOT NULL,
    "reporterUserId" TEXT NOT NULL,
    "reason" "MessageReportReason" NOT NULL,
    "decision" "MessageReportDecision",
    "reviewedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "MessageReport_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "MessageReport_businessId_messageId_fkey" FOREIGN KEY ("businessId", "messageId") REFERENCES "Message"("businessId", "id") ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT "MessageReport_reporterUserId_fkey" FOREIGN KEY ("reporterUserId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE
);
CREATE UNIQUE INDEX "MessageReport_businessId_messageId_reporterUserId_key" ON "MessageReport"("businessId", "messageId", "reporterUserId");
CREATE INDEX "MessageReport_businessId_reviewedAt_createdAt_idx" ON "MessageReport"("businessId", "reviewedAt", "createdAt");
