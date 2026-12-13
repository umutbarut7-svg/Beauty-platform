CREATE TABLE "CustomerResultDemand" (
    "id" TEXT NOT NULL,
    "ownerId" TEXT NOT NULL,
    "service" VARCHAR(120) NOT NULL,
    "resultSkill" VARCHAR(64) NOT NULL,
    "city" VARCHAR(100) NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "CustomerResultDemand_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "CustomerResultDemand_ownerId_fkey" FOREIGN KEY ("ownerId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE
);
CREATE UNIQUE INDEX "CustomerResultDemand_ownerId_service_resultSkill_city_key"
    ON "CustomerResultDemand"("ownerId", "service", "resultSkill", "city");
