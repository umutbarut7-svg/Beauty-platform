CREATE TABLE "PassportPhoto" (
  "photoId" TEXT PRIMARY KEY,
  "ownerId" TEXT NOT NULL,
  "resultId" TEXT NOT NULL,
  "side" TEXT NOT NULL CHECK ("side" IN ('BEFORE', 'AFTER')),
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "PassportPhoto_ownerId_photoId_fkey" FOREIGN KEY ("ownerId", "photoId") REFERENCES "MvpPhoto"("ownerId", "id") ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT "PassportPhoto_resultId_fkey" FOREIGN KEY ("resultId") REFERENCES "BeautyJobResult"("id") ON DELETE CASCADE ON UPDATE CASCADE
);
CREATE UNIQUE INDEX "PassportPhoto_ownerId_photoId_key" ON "PassportPhoto"("ownerId", "photoId");
CREATE UNIQUE INDEX "PassportPhoto_resultId_side_key" ON "PassportPhoto"("resultId", "side");
