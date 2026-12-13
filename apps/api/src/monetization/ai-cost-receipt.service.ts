import {
  BadRequestException,
  ConflictException,
  Inject,
  Injectable,
} from "@nestjs/common";
import { PRISMA_SERVICE } from "../database/database.tokens.js";
import type { PrismaService } from "../database/prisma.service.js";

const MAX_BIGINT = 9_223_372_036_854_775_807n;
const SCALE = 1_000_000n;

interface AICostInput {
  eventId: string;
  configurationId: string;
  inputTokens: bigint;
  outputTokens: bigint;
  toolExecutions: bigint;
  occurredAt: Date;
}

function validQuantity(value: bigint) {
  return typeof value === "bigint" && value >= 0n && value <= MAX_BIGINT;
}

@Injectable()
export class AICostReceiptService {
  constructor(@Inject(PRISMA_SERVICE) private readonly db: PrismaService) {}

  // Internal only: the caller must bind business and event IDs to trusted usage.
  // This records provider cost, not a charge or customer balance mutation.
  async record(businessId: string, input: AICostInput) {
    if (
      !businessId ||
      !input.eventId ||
      input.eventId.length > 128 ||
      input.eventId.startsWith("provider-") ||
      !input.configurationId ||
      !Number.isFinite(input.occurredAt.getTime()) ||
      ![input.inputTokens, input.outputTokens, input.toolExecutions].every(
        validQuantity,
      )
    )
      throw new BadRequestException("Invalid AI cost usage");

    return this.db.$transaction(async (tx: PrismaService) => {
      await tx.$queryRawUnsafe(
        "SELECT pg_advisory_xact_lock(hashtext($1))::text",
        JSON.stringify(["ai-cost-receipt", businessId, input.eventId]),
      );
      const existing = await tx.aICostReceipt.findUnique({
        where: {
          businessId_eventId: { businessId, eventId: input.eventId },
        },
      });
      if (existing) {
        if (
          existing.configurationId !== input.configurationId ||
          existing.inputTokens !== input.inputTokens ||
          existing.outputTokens !== input.outputTokens ||
          existing.toolExecutions !== input.toolExecutions ||
          existing.occurredAt.getTime() !== input.occurredAt.getTime()
        )
          throw new ConflictException("AI cost receipt replay mismatch");
        return existing;
      }
      const profile = await tx.tenantGlobalizationProfile.findUnique({
        where: { businessId },
        select: { marketId: true },
      });
      if (!profile)
        throw new ConflictException("AI cost tenant market unavailable");
      const rate = await tx.aICostConfiguration.findFirst({
        where: {
          id: input.configurationId,
          marketId: profile.marketId,
          status: "ACTIVE",
          effectiveFrom: { lte: input.occurredAt },
          OR: [
            { effectiveTo: null },
            { effectiveTo: { gt: input.occurredAt } },
          ],
        },
      });
      if (!rate)
        throw new ConflictException("AI cost configuration unavailable");
      if (
        !/^[A-Z]{3}$/.test(rate.currency) ||
        ![
          rate.inputPerMillionMinor,
          rate.outputPerMillionMinor,
          rate.toolExecutionMinor,
        ].every(validQuantity)
      )
        throw new ConflictException("Invalid AI cost configuration");
      const costMicroMinor =
        input.inputTokens * BigInt(rate.inputPerMillionMinor) +
        input.outputTokens * BigInt(rate.outputPerMillionMinor) +
        input.toolExecutions * BigInt(rate.toolExecutionMinor) * SCALE;
      if (costMicroMinor > MAX_BIGINT)
        throw new ConflictException("AI cost exceeds storage range");
      return tx.aICostReceipt.create({
        data: {
          businessId,
          eventId: input.eventId,
          configurationId: rate.id,
          currency: rate.currency,
          inputTokens: input.inputTokens,
          outputTokens: input.outputTokens,
          toolExecutions: input.toolExecutions,
          occurredAt: input.occurredAt,
          inputPerMillionMinor: rate.inputPerMillionMinor,
          outputPerMillionMinor: rate.outputPerMillionMinor,
          toolExecutionMinor: rate.toolExecutionMinor,
          costMicroMinor,
        },
      });
    });
  }
}
