import {
  ConflictException,
  Inject,
  Injectable,
  ServiceUnavailableException,
} from "@nestjs/common";
import { createHash } from "node:crypto";
import { PRISMA_SERVICE } from "../database/database.tokens.js";
import type { PrismaService } from "../database/prisma.service.js";
import { evaluateAICostBudget } from "./ai-cost-budget.js";

// The OpenAI transport times out after 20 seconds. Allow extra time for
// settlement before treating a dispatched call as potentially interrupted.
const DISPATCH_SETTLEMENT_GRACE_MS = 5 * 60 * 1000;

function unsafeProviderCalls(provider: string, currency: string, now: Date) {
  return {
    provider,
    OR: [
      { NOT: { currency } },
      { state: "UNKNOWN" as const },
      {
        state: "DISPATCHED" as const,
        updatedAt: {
          lte: new Date(now.getTime() - DISPATCH_SETTLEMENT_GRACE_MS),
        },
      },
    ],
  };
}

const MAX = 9_223_372_036_854_775_807n;
const valid = (n: bigint) => typeof n === "bigint" && n >= 0n && n <= MAX;
const deny = () =>
  new ServiceUnavailableException("AI_COST_ADMISSION_REQUIRED");

type ReserveInput = {
  eventId: string;
  actorId: string;
  businessId?: string;
  configurationId: string;
  provider: string;
  model: string;
  maxInputTokens: bigint;
  maxOutputTokens: bigint;
};

// Internal only: caller supplies trusted authenticated actor, tenant, event and
// operator-approved pricing configuration, never client-selected amounts.
// Lifetime provider budget, not a daily reset. Unknown outcomes retain holds.
@Injectable()
export class AIProviderBudgetService {
  constructor(@Inject(PRISMA_SERVICE) private readonly db: PrismaService) {}

  private lock(tx: PrismaService, provider: string) {
    return tx.$queryRawUnsafe(
      "SELECT pg_advisory_xact_lock(hashtext($1))::text",
      JSON.stringify(["ai-provider-budget", provider]),
    );
  }

  async reserve(input: ReserveInput) {
    if (
      !input.actorId ||
      !input.configurationId ||
      !input.model ||
      input.provider !== "OPENAI" ||
      !/^[A-Za-z0-9_-]{1,128}$/.test(input.eventId) ||
      !valid(input.maxInputTokens) ||
      !valid(input.maxOutputTokens)
    )
      throw deny();
    return this.db.$transaction(async (tx: PrismaService) => {
      await this.lock(tx, input.provider);
      const existing = await tx.aIProviderCall.findUnique({
        where: { eventId: input.eventId },
      });
      // Never replay an external operation, even if the prior response was lost.
      if (existing)
        throw new ConflictException("AI_PROVIDER_EVENT_ALREADY_RESERVED");
      const budget = await tx.aIProviderBudget.findUnique({
        where: { provider: input.provider },
      });
      if (!budget?.enabled || !valid(budget.limitMicroMinor)) throw deny();
      const now = new Date();
      const profile = input.businessId
        ? await tx.tenantGlobalizationProfile.findUnique({
            where: { businessId: input.businessId },
            select: { marketId: true },
          })
        : null;
      if (input.businessId && !profile) throw deny();
      const rate = await tx.aICostConfiguration.findFirst({
        where: {
          id: input.configurationId,
          provider: input.provider,
          model: input.model,
          currency: budget.currency,
          status: "ACTIVE",
          ...(profile ? { marketId: profile.marketId } : {}),
          effectiveFrom: { lte: now },
          OR: [{ effectiveTo: null }, { effectiveTo: { gt: now } }],
        },
      });
      if (
        !rate ||
        !valid(rate.inputPerMillionMinor) ||
        !valid(rate.outputPerMillionMinor)
      )
        throw deny();
      const estimate =
        input.maxInputTokens * rate.inputPerMillionMinor +
        input.maxOutputTokens * rate.outputPerMillionMinor;
      if (!valid(estimate) || estimate === 0n) throw deny();
      // A single provider-wide lock prevents concurrent oversubscription across
      // customer and business callers. No currency conversion or floating point.
      const invalid = await tx.aIProviderCall.findFirst({
        where: unsafeProviderCalls(input.provider, budget.currency, now),
        select: { id: true },
      });
      if (invalid) throw deny();
      const [settled, reserved] = await Promise.all([
        tx.aIProviderCall.aggregate({
          where: { provider: input.provider, state: "SETTLED" },
          _sum: { actualMicroMinor: true },
        }),
        tx.aIProviderCall.aggregate({
          where: {
            provider: input.provider,
            state: { in: ["RESERVED", "DISPATCHED", "UNKNOWN"] },
          },
          _sum: { estimatedMicroMinor: true },
        }),
      ]);
      if (
        !evaluateAICostBudget(
          {
            currency: budget.currency,
            limitMicroMinor: budget.limitMicroMinor,
            settledMicroMinor: settled._sum.actualMicroMinor ?? 0n,
            reservedMicroMinor: reserved._sum.estimatedMicroMinor ?? 0n,
          },
          { currency: budget.currency, estimatedMicroMinor: estimate },
        ).allowed
      )
        throw deny();
      return tx.aIProviderCall.create({
        data: {
          eventId: input.eventId,
          provider: input.provider,
          model: input.model,
          configurationId: rate.id,
          businessId: input.businessId,
          actorKey: createHash("sha256").update(input.actorId).digest("hex"),
          currency: budget.currency,
          inputPerMillionMinor: rate.inputPerMillionMinor,
          outputPerMillionMinor: rate.outputPerMillionMinor,
          estimatedMicroMinor: estimate,
        },
        select: { id: true, provider: true },
      });
    });
  }

  private async change(
    provider: string,
    id: string,
    from: "RESERVED" | "DISPATCHED",
    to: "DISPATCHED" | "UNKNOWN" | "CANCELLED",
  ) {
    return this.db.$transaction(async (tx: PrismaService) => {
      await this.lock(tx, provider);
      if (to === "DISPATCHED") {
        const budget = await tx.aIProviderBudget.findUnique({
          where: { provider },
        });
        if (!budget?.enabled || !valid(budget.limitMicroMinor)) throw deny();
        const row = await tx.aIProviderCall.findFirst({
          where: { id, provider, state: "RESERVED" },
        });
        if (
          !row ||
          row.currency !== budget.currency ||
          !valid(row.estimatedMicroMinor)
        )
          throw deny();
        const invalid = await tx.aIProviderCall.findFirst({
          where: unsafeProviderCalls(provider, budget.currency, new Date()),
          select: { id: true },
        });
        if (invalid) throw deny();
        const [settled, reserved] = await Promise.all([
          tx.aIProviderCall.aggregate({
            where: { provider, state: "SETTLED" },
            _sum: { actualMicroMinor: true },
          }),
          tx.aIProviderCall.aggregate({
            where: {
              provider,
              state: { in: ["RESERVED", "DISPATCHED", "UNKNOWN"] },
            },
            _sum: { estimatedMicroMinor: true },
          }),
        ]);
        const actual = settled._sum.actualMicroMinor ?? 0n,
          held = reserved._sum.estimatedMicroMinor ?? 0n;
        if (
          !valid(actual) ||
          !valid(held) ||
          held < row.estimatedMicroMinor ||
          actual + held > budget.limitMicroMinor
        )
          throw deny();
      }
      const result = await tx.aIProviderCall.updateMany({
        where: { id, provider, state: from },
        data: { state: to },
      });
      if (result.count !== 1)
        throw new ConflictException("AI_PROVIDER_CALL_STATE_CHANGED");
      if (to === "UNKNOWN")
        await tx.aIProviderBudget.update({
          where: { provider },
          data: { enabled: false },
        });
    });
  }

  dispatch(provider: string, id: string) {
    return this.change(provider, id, "RESERVED", "DISPATCHED");
  }
  cancelBeforeDispatch(provider: string, id: string) {
    return this.change(provider, id, "RESERVED", "CANCELLED");
  }
  markUnknown(provider: string, id: string) {
    return this.change(provider, id, "DISPATCHED", "UNKNOWN");
  }

  async settle(
    provider: string,
    id: string,
    inputTokens: bigint,
    outputTokens: bigint,
  ) {
    if (!valid(inputTokens) || !valid(outputTokens)) throw deny();
    return this.db.$transaction(async (tx: PrismaService) => {
      await this.lock(tx, provider);
      const row = await tx.aIProviderCall.findFirst({
        where: { id, provider },
      });
      if (!row) throw deny();
      if (row.state === "SETTLED") {
        if (
          row.inputTokens !== inputTokens ||
          row.outputTokens !== outputTokens
        )
          throw new ConflictException("AI_PROVIDER_SETTLEMENT_REPLAY_MISMATCH");
        return;
      }
      if (row.state !== "DISPATCHED" && row.state !== "UNKNOWN")
        throw new ConflictException("AI_PROVIDER_CALL_STATE_CHANGED");
      const actual =
        inputTokens * row.inputPerMillionMinor +
        outputTokens * row.outputPerMillionMinor;
      if (!valid(actual)) throw deny();
      // The provider call is the canonical spend record. A tenant reporting
      // receipt is its atomic projection, not a second charge. Public customer
      // calls have no fabricated tenant. Reserve-time price snapshot is used.
      if (row.businessId) {
        const eventId = "provider-" + row.id;
        await tx.$queryRawUnsafe(
          "SELECT pg_advisory_xact_lock(hashtext($1))::text",
          JSON.stringify(["ai-cost-receipt", row.businessId, eventId]),
        );
        const prior = await tx.aICostReceipt.findUnique({
          where: {
            businessId_eventId: { businessId: row.businessId, eventId },
          },
        });
        if (prior)
          throw new ConflictException("AI_PROVIDER_RECEIPT_ALREADY_EXISTS");
        await tx.aICostReceipt.create({
          data: {
            businessId: row.businessId,
            eventId,
            configurationId: row.configurationId,
            currency: row.currency,
            inputTokens,
            outputTokens,
            toolExecutions: 0n,
            occurredAt: row.createdAt,
            inputPerMillionMinor: row.inputPerMillionMinor,
            outputPerMillionMinor: row.outputPerMillionMinor,
            toolExecutionMinor: 0n,
            costMicroMinor: actual,
          },
        });
      }
      await tx.aIProviderCall.update({
        where: { id },
        data: {
          state: "SETTLED",
          inputTokens,
          outputTokens,
          actualMicroMinor: actual,
        },
      });
      // Record an unexpected overage rather than hide it or reject the receipt.
      if (actual > row.estimatedMicroMinor)
        await tx.aIProviderBudget.update({
          where: { provider },
          data: { enabled: false },
        });
    });
  }
}
