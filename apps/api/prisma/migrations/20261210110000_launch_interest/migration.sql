CREATE TABLE "LaunchInterest" (
 "ownerId" TEXT NOT NULL,
 "consentVersion" TEXT NOT NULL,
 "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
 CONSTRAINT "LaunchInterest_pkey" PRIMARY KEY ("ownerId"),
 CONSTRAINT "LaunchInterest_consent_check" CHECK ("consentVersion"='LAUNCH_INTEREST_V1'),
 CONSTRAINT "LaunchInterest_ownerId_fkey" FOREIGN KEY ("ownerId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE
);
