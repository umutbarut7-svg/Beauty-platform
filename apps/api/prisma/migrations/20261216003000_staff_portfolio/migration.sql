ALTER TABLE "Staff"
  ADD COLUMN "portfolioLinks" TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[],
  ADD COLUMN "portfolioApprovedAt" TIMESTAMP(3),
  ADD COLUMN "portfolioApprovedBy" TEXT,
  ADD CONSTRAINT "Staff_portfolio_approval" CHECK (
    cardinality("portfolioLinks") <= 6 AND
    (cardinality("portfolioLinks") = 0 OR
      ("portfolioApprovedAt" IS NOT NULL AND "portfolioApprovedBy" IS NOT NULL))
  );
