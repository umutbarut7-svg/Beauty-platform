/* eslint-disable @typescript-eslint/consistent-type-imports */
import {
  Controller,
  Get,
  Inject,
  ServiceUnavailableException,
} from "@nestjs/common";
import { createHealthStatus } from "@beauty-platform/types";
import { Public } from "../auth/auth.decorators.js";
import { PRISMA_SERVICE } from "../database/database.tokens.js";
import type { PrismaService } from "../database/prisma.service.js";
import { MetricsService } from "./metrics.service.js";

@Controller("health")
export class HealthController {
  constructor(
    @Inject(PRISMA_SERVICE) private readonly db: PrismaService,
    private readonly metrics: MetricsService,
  ) {}
  @Public()
  @Get()
  live() {
    return createHealthStatus("api");
  }
  @Public()
  @Get("ready")
  async ready() {
    try {
      if (process.env.NODE_ENV === "production") {
        // Check the writer and resolve core relations without reading customer rows.
        const rows: Array<{ writable: boolean }> = await this.db
          .$queryRawUnsafe(`
SELECT NOT pg_is_in_recovery() AND current_setting('transaction_read_only') = 'off' AS writable,
(SELECT "amountMinor" FROM "FinancialLedgerEntry" LIMIT 0) AS ledger,
(SELECT "appointmentId" FROM "GrowthCampaignBooking" LIMIT 0) AS attribution
`);
        if (rows[0]?.writable !== true) throw new Error("Database unavailable");
      } else await this.db.$queryRawUnsafe("SELECT 1");
      this.metrics.database();
      return { status: "ready" as const };
    } catch {
      this.metrics.database(true);
      this.metrics.dependencyFailure();
      throw new ServiceUnavailableException({ status: "unavailable" });
    }
  }
}
