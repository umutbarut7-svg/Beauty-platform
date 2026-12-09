import { BadRequestException, Inject, Injectable } from "@nestjs/common";
import { PRISMA_SERVICE } from "../database/database.tokens.js";
import type { PrismaService } from "../database/prisma.service.js";

// Internal maintenance only. No caller-selected tables, cutoff, tenant
// deletion, scheduler, or HTTP route. Keep expired counters for an additional
// day to tolerate normal clock skew and delayed in-flight transactions.
@Injectable()
export class RateBucketMaintenanceService {
  constructor(@Inject(PRISMA_SERVICE) private readonly db: PrismaService) {}

  async pruneExpired(batchSize = 250) {
    if (!Number.isSafeInteger(batchSize) || batchSize < 1 || batchSize > 1000)
      throw new BadRequestException(
        "Invalid rate bucket maintenance batch size",
      );

    const rows = (await this.db.$queryRawUnsafe(
      `WITH cutoff AS (
        SELECT (CURRENT_TIMESTAMP AT TIME ZONE 'UTC') - INTERVAL '24 hours' AS at
      ), abuse_candidates AS (
        SELECT b."id" FROM "AbuseLimitBucket" b, cutoff
        WHERE b."expiresAt" < cutoff.at
        ORDER BY b."expiresAt", b."id"
        LIMIT $1 FOR UPDATE OF b SKIP LOCKED
      ), api_candidates AS (
        SELECT b."id" FROM "APIRateLimitBucket" b, cutoff
        WHERE b."expiresAt" < cutoff.at
        ORDER BY b."expiresAt", b."id"
        LIMIT $1 FOR UPDATE OF b SKIP LOCKED
      ), deleted_abuse AS (
        DELETE FROM "AbuseLimitBucket" b USING abuse_candidates c, cutoff
        WHERE b."id" = c."id" AND b."expiresAt" < cutoff.at
        RETURNING b."id"
      ), deleted_api AS (
        DELETE FROM "APIRateLimitBucket" b USING api_candidates c, cutoff
        WHERE b."id" = c."id" AND b."expiresAt" < cutoff.at
        RETURNING b."id"
      )
      SELECT (SELECT COUNT(*) FROM deleted_abuse) AS abuse,
             (SELECT COUNT(*) FROM deleted_api) AS api`,
      batchSize,
    )) as Array<{ abuse: bigint; api: bigint }>;
    const result = rows[0];
    if (
      !result ||
      result.abuse < 0n ||
      result.api < 0n ||
      result.abuse > BigInt(batchSize) ||
      result.api > BigInt(batchSize)
    )
      throw new Error("Invalid rate bucket maintenance result");

    return {
      abuseDeleted: result.abuse.toString(),
      apiDeleted: result.api.toString(),
      batchSize,
      // A full batch suggests more work. An empty batch does not prove all
      // expired rows are gone, because concurrent writers may hold locks.
      batchFilled:
        result.abuse === BigInt(batchSize) || result.api === BigInt(batchSize),
    };
  }
}
