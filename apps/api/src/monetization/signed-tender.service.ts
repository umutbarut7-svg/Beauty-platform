/* eslint-disable @typescript-eslint/consistent-type-imports */
import {
  Body,
  Controller,
  Get,
  Header,
  Inject,
  Injectable,
  Param,
  Post,
  BadRequestException,
  NotFoundException,
  ConflictException,
} from "@nestjs/common";
import { IsIn, IsString, Matches, IsObject } from "class-validator";
import { Throttle } from "@nestjs/throttler";
import { DateTime } from "luxon";
import { Prisma } from "@prisma/client";
import { CurrentUser } from "../auth/auth.decorators.js";
import type { AuthenticatedUser } from "../auth/auth.types.js";
import { PermissionsService } from "../auth/permissions.service.js";
import { ResourceIdPipe } from "../businesses/resource-id.pipe.js";
import { PRISMA_SERVICE } from "../database/database.tokens.js";
import type { PrismaService } from "../database/prisma.service.js";
import {
  configuredTenderMethods,
  verifyTenderEvidence,
} from "./signed-tender-evidence.js";
import { reconcileExternalTender } from "./external-tender-reconciliation.js";
class CompareDto {
  @IsString() @Matches(/^\d{4}-\d{2}-\d{2}$/) day!: string;
  @IsIn(["POS", "BANK_TRANSFER"]) method!: "POS" | "BANK_TRANSFER";
  @IsObject() evidence!: Record<string, unknown>;
}
@Injectable()
export class SignedTenderService {
  constructor(
    @Inject(PRISMA_SERVICE) private readonly db: PrismaService,
    private readonly permissions: PermissionsService,
  ) {}
  async availability(user: AuthenticatedUser, businessId: string) {
    await this.permissions.assertBusinessAccess(
      user,
      businessId,
      "financial:read",
    );
    const methods = configuredTenderMethods(businessId);
    return { businessId, enabled: methods.length > 0, methods };
  }
  async compare(
    user: AuthenticatedUser,
    businessId: string,
    input: CompareDto,
  ) {
    if (
      !/^\d{4}-\d{2}-\d{2}$/.test(input.day) ||
      !["POS", "BANK_TRANSFER"].includes(input.method)
    )
      throw new BadRequestException("Invalid statement scope");
    return this.db.$transaction(
      async (tx: PrismaService) => {
        await this.permissions.assertBusinessAccess(
          user,
          businessId,
          "financial:read",
          tx,
        );
        const tenant = await tx.business.findUnique({
          where: { id: businessId },
          select: { timezone: true },
        });
        if (!tenant) throw new NotFoundException("Business not found");
        const local = DateTime.fromISO(input.day, {
            zone: tenant.timezone,
          }).startOf("day"),
          next = local.plus({ days: 1 }),
          now = new Date();
        if (
          !local.isValid ||
          local.toISODate() !== input.day ||
          next.toMillis() > now.getTime()
        )
          throw new BadRequestException("Only completed local days supported");
        const start = local.toJSDate(),
          end = next.toJSDate(),
          scope = {
            businessId,
            method: input.method,
            start,
            end,
            currency: "TRY",
          };
        const evidence = verifyTenderEvidence(input.evidence, scope, now);
        // Sum all relevant entries, not just the displayed first page.
        const groups: Array<{
          type: string;
          currency: string;
          _sum: { amountMinor: bigint | null };
        }> = await tx.financialLedgerEntry.groupBy({
          by: ["type", "currency"],
          where: {
            businessId,
            tenderMethod: input.method,
            type: { in: ["CHARGE", "REFUND"] },
            createdAt: { gte: start, lt: end },
          },
          _sum: { amountMinor: true },
        });
        if (
          groups.some(
            (g) =>
              g.currency !== "TRY" ||
              typeof g._sum.amountMinor !== "bigint" ||
              g._sum.amountMinor < 0n,
          )
        )
          throw new ConflictException("Mixed or invalid ledger currency");
        const sum = (type: string) =>
          groups
            .filter((g) => g.type === type)
            .reduce((a, g) => a + g._sum.amountMinor!, 0n);
        const ledger = {
          ...scope,
          collectedMinor: sum("CHARGE"),
          refundedMinor: sum("REFUND"),
        };
        const observed = {
          ...scope,
          evidenceId: evidence.evidenceId,
          coverage: evidence.coverage,
          basis: evidence.basis,
          collectedMinor: BigInt(evidence.collectedMinor),
          refundedMinor: BigInt(evidence.refundedMinor),
        };
        // Legacy charges and refunds without a tender may belong to either method.
        const unknownTenderCount = await tx.financialLedgerEntry.count({
          where: {
            businessId,
            currency: scope.currency,
            tenderMethod: null,
            type: { in: ["CHARGE", "REFUND"] },
            createdAt: { gte: start, lt: end },
          },
        });
        const result = reconcileExternalTender(ledger, observed);
        return {
          businessId,
          day: input.day,
          timezone: tenant.timezone,
          method: input.method,
          currency: "TRY",
          start: start.toISOString(),
          end: end.toISOString(),
          evidenceId: evidence.evidenceId,
          signerId: evidence.signerId,
          issuedAt: evidence.issuedAt,
          coverage: evidence.coverage,
          basis: evidence.basis,
          provenance: "CONFIGURED_SIGNER_SIGNATURE_VERIFIED",
          transactionLevelVerified: false,
          persisted: false,
          comparedAt: now.toISOString(),
          ledgerCollectedMinor: ledger.collectedMinor.toString(),
          ledgerRefundedMinor: ledger.refundedMinor.toString(),
          observedCollectedMinor: evidence.collectedMinor,
          observedRefundedMinor: evidence.refundedMinor,
          unknownTenderCount: String(unknownTenderCount),
          status: unknownTenderCount ? "INSUFFICIENT_EVIDENCE" : result.status,
          collectionVarianceMinor: unknownTenderCount
            ? null
            : (result.collectionVarianceMinor?.toString() ?? null),
          refundVarianceMinor: unknownTenderCount
            ? null
            : (result.refundVarianceMinor?.toString() ?? null),
          netVarianceMinor: unknownTenderCount
            ? null
            : (result.netVarianceMinor?.toString() ?? null),
        };
      },
      { isolationLevel: Prisma.TransactionIsolationLevel.RepeatableRead },
    );
  }
}
@Controller("businesses/:businessId/financial/signed-tender")
@Throttle({ default: { limit: 10, ttl: 60000 } })
export class SignedTenderController {
  constructor(private readonly service: SignedTenderService) {}
  @Get()
  @Header("Cache-Control", "no-store")
  availability(
    @CurrentUser() user: AuthenticatedUser,
    @Param("businessId", ResourceIdPipe) b: string,
  ) {
    return this.service.availability(user, b);
  }
  @Post("compare")
  @Header("Cache-Control", "no-store")
  compare(
    @CurrentUser() user: AuthenticatedUser,
    @Param("businessId", ResourceIdPipe) b: string,
    @Body() input: CompareDto,
  ) {
    return this.service.compare(user, b, input);
  }
}
