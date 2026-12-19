CREATE TABLE "StaffRating" (
  "appointmentId" TEXT PRIMARY KEY,
  "businessId" TEXT NOT NULL,
  "staffId" TEXT NOT NULL,
  "score" INTEGER NOT NULL CHECK ("score" BETWEEN 1 AND 5),
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  FOREIGN KEY ("businessId","appointmentId") REFERENCES "Appointment" ("businessId","id") ON DELETE CASCADE ON UPDATE CASCADE,
  FOREIGN KEY ("businessId","staffId") REFERENCES "Staff" ("businessId","id") ON DELETE CASCADE ON UPDATE CASCADE
);
CREATE UNIQUE INDEX "StaffRating_businessId_appointmentId_key" ON "StaffRating" ("businessId","appointmentId");
CREATE INDEX "StaffRating_businessId_staffId_idx" ON "StaffRating" ("businessId","staffId");
