ALTER TABLE "CashRecoveryOperation" ADD COLUMN "domain" TEXT NOT NULL DEFAULT 'CASH', ADD COLUMN "resultId" TEXT;
ALTER TABLE "CashRecoveryOperation" ADD CONSTRAINT "CashRecoveryOperation_domain_check" CHECK ("domain" IN ('CASH','SALES'));
ALTER TABLE "CashRecoveryOperation" ADD CONSTRAINT "CashRecoveryOperation_sales_result_check" CHECK ("domain" <> 'SALES' OR ("status" = 'COMPLETED') = ("resultId" IS NOT NULL));
