import { HttpException, HttpStatus, Inject, Injectable } from "@nestjs/common";
import { PRISMA_SERVICE } from "../database/database.tokens.js";
import type { PrismaService } from "../database/prisma.service.js";
import type { ApiPrincipal } from "./public-api.types.js";
import {
  ALL_PUBLIC_OPERATIONS,
  boundedPublicOperation,
} from "./public-api-operation.js";
export interface PublicRateLimiter {
  consume(
    principal: ApiPrincipal,
    operation: string,
  ): Promise<{ limit: number; remaining: number; resetAt: string }>;
}
@Injectable()
export class PublicApiRateLimitService implements PublicRateLimiter {
  private readonly limit = 120;
  private readonly clientLimit = 600;
  constructor(@Inject(PRISMA_SERVICE) private readonly db: PrismaService) {}
  async consume(p: ApiPrincipal, operation: string) {
    const bounded = boundedPublicOperation(operation);
    const result = await this.db.$transaction(async (tx: PrismaService) => {
      await tx.$queryRawUnsafe(
        "SELECT pg_advisory_xact_lock(hashtext($1))::text",
        JSON.stringify(["public-api-client-rate", p.businessId, p.clientId]),
      );
      const now = Date.now();
      const windowStart = new Date(Math.floor(now / 60000) * 60000);
      const resetAt = new Date(windowStart.getTime() + 60000);
      const key = (operationKey: string) => ({
        clientId: p.clientId,
        businessId: p.businessId,
        operation: operationKey,
        windowStart,
      });
      const aggregateKey = key(ALL_PUBLIC_OPERATIONS);
      const operationKey = key(bounded);
      const aggregate = await tx.aPIRateLimitBucket.findUnique({
        where: { clientId_businessId_operation_windowStart: aggregateKey },
      });
      const existing = await tx.aPIRateLimitBucket.findUnique({
        where: { clientId_businessId_operation_windowStart: operationKey },
      });
      if (
        (aggregate?.count ?? 0) >= this.clientLimit ||
        (existing?.count ?? 0) >= this.limit
      )
        return { denied: true, remaining: 0, resetAt };

      const increment = (bucketKey: ReturnType<typeof key>) =>
        tx.aPIRateLimitBucket.upsert({
          where: { clientId_businessId_operation_windowStart: bucketKey },
          create: { ...bucketKey, count: 1, expiresAt: resetAt },
          update: { count: { increment: 1 } },
        });
      const all = await increment(aggregateKey);
      const row = await increment(operationKey);
      return {
        denied: false,
        remaining: Math.min(
          this.limit - row.count,
          this.clientLimit - all.count,
        ),
        resetAt,
      };
    });
    const { denied, remaining, resetAt } = result;
    if (denied)
      throw new HttpException(
        {
          code: "RATE_LIMITED",
          limit: this.limit,
          remaining: 0,
          retryAfterSeconds: Math.max(
            1,
            Math.ceil((resetAt.getTime() - Date.now()) / 1000),
          ),
        },
        HttpStatus.TOO_MANY_REQUESTS,
      );
    return {
      limit: this.limit,
      remaining: Math.max(0, remaining),
      resetAt: resetAt.toISOString(),
    };
  }
}
