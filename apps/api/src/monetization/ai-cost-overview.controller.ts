/* eslint-disable @typescript-eslint/consistent-type-imports */
import {
  Controller,
  Get,
  Header,
  Inject,
  NotFoundException,
  Param,
} from "@nestjs/common";
import { DateTime, IANAZone } from "luxon";
import { CurrentUser } from "../auth/auth.decorators.js";
import type { AuthenticatedUser } from "../auth/auth.types.js";
import { PermissionsService } from "../auth/permissions.service.js";
import { ResourceIdPipe } from "../businesses/resource-id.pipe.js";
import { PRISMA_SERVICE } from "../database/database.tokens.js";
import type { PrismaService } from "../database/prisma.service.js";
import { readAICostTotals } from "./ai-cost-totals.js";

type Pending = {
  currency: string;
  state: "RESERVED" | "DISPATCHED" | "UNKNOWN";
  estimatedMicroMinor: string;
  callCount: string;
};

@Controller("businesses/:businessId/financial/ai-cost-overview")
export class AICostOverviewController {
  constructor(
    @Inject(PRISMA_SERVICE) private readonly db: PrismaService,
    private readonly permissions: PermissionsService,
  ) {}

  @Get()
  @Header("Cache-Control", "no-store")
  async read(
    @CurrentUser() user: AuthenticatedUser,
    @Param("businessId", ResourceIdPipe) businessId: string,
  ) {
    await this.permissions.assertBusinessAccess(
      user,
      businessId,
      "financial:manage",
    );
    return this.db.$transaction(
      async (tx: PrismaService) => {
        const business = await tx.business.findUnique({
          where: { id: businessId },
          select: { timezone: true },
        });
        if (!business || !IANAZone.isValidZone(business.timezone))
          throw new NotFoundException("Business calendar unavailable");
        const now = DateTime.now().setZone(business.timezone);
        const start = now.startOf("day").minus({ days: 29 });
        const [costs, pending]: [
          Awaited<ReturnType<typeof readAICostTotals>>,
          Pending[],
        ] = await Promise.all([
          readAICostTotals(tx, businessId, start.toJSDate(), now.toJSDate()),
          tx.$queryRawUnsafe(
            `SELECT currency, state::text, SUM("estimatedMicroMinor"::numeric)::text AS "estimatedMicroMinor",
                  COUNT(*)::text AS "callCount"
           FROM "AIProviderCall"
           WHERE "businessId" = $1 AND state IN ('RESERVED', 'DISPATCHED', 'UNKNOWN')
           GROUP BY currency, state ORDER BY currency, state`,
            businessId,
          ),
        ]);
        return {
          businessId,
          from: start.toISODate(),
          through: now.toISODate(),
          asOf: now.toJSDate().toISOString(),
          timezone: business.timezone,
          costs,
          pending,
        };
      },
      { isolationLevel: "RepeatableRead" },
    );
  }
}
