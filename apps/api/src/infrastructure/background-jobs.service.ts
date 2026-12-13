/* eslint-disable @typescript-eslint/consistent-type-imports */
import { randomUUID } from "node:crypto";
import type { OnModuleDestroy } from "@nestjs/common";
import { Inject, Injectable, Logger } from "@nestjs/common";
import { PRISMA_SERVICE } from "../database/database.tokens.js";
import type { PrismaService } from "../database/prisma.service.js";
import { MetricsService } from "./metrics.service.js";
import { requestContext } from "./request-context.js";
import { sanitizeTelemetry } from "./sanitizer.js";

export interface EnqueueJob {
  businessId: string;
  type: string;
  idempotencyKey: string;
  payload: unknown;
  maxAttempts?: number;
  availableAt?: Date;
  correlationId?: string;
  actorId?: string;
}
export interface ClaimedJob {
  id: string;
  businessId: string;
  type: string;
  payload: unknown;
  attempts: number;
  maxAttempts: number;
  correlationId: string;
  actorId: string | null;
}
export type JobHandler = (job: ClaimedJob) => Promise<void>;

const sanitizeError = (error: unknown) => {
  return error instanceof Error
    ? error.name.slice(0, 100)
    : "JobExecutionError";
};

@Injectable()
export class BackgroundJobsService implements OnModuleDestroy {
  private readonly logger = new Logger(BackgroundJobsService.name);
  private readonly handlers = new Map<string, JobHandler>();
  private acceptingWork = true;
  constructor(
    @Inject(PRISMA_SERVICE) private readonly db: PrismaService,
    private readonly metrics: MetricsService,
  ) {}
  register(type: string, handler: JobHandler) {
    if (this.handlers.has(type))
      throw new Error(`Handler already registered: ${type}`);
    this.handlers.set(type, handler);
  }
  onModuleDestroy() {
    this.acceptingWork = false;
  }
  enqueue(job: EnqueueJob) {
    const maxAttempts = job.maxAttempts ?? 3;
    if (!Number.isInteger(maxAttempts) || maxAttempts < 1 || maxAttempts > 10)
      throw new Error("maxAttempts must be between 1 and 10");
    const context = requestContext.get();
    return this.db.backgroundJob.upsert({
      where: {
        businessId_type_idempotencyKey: {
          businessId: job.businessId,
          type: job.type,
          idempotencyKey: job.idempotencyKey,
        },
      },
      create: {
        ...job,
        maxAttempts,
        correlationId: job.correlationId ?? context?.requestId ?? randomUUID(),
        actorId: job.actorId ?? context?.actorId,
      },
      update: {},
    });
  }
  async processNext(registeredOnly = false): Promise<boolean> {
    if (!this.acceptingWork) return false;
    if (registeredOnly && !this.handlers.size) return false;
    const typeFilter = registeredOnly ? ' AND "type" = ANY($1::text[])' : "";
    const rows = (await this.db.$queryRawUnsafe(
      `WITH exhausted AS (
         SELECT "id" FROM "BackgroundJob"
         WHERE "status" = 'PROCESSING'
           AND "lockedAt" < NOW() - INTERVAL '5 minutes'
           AND "attempts" >= "maxAttempts"${typeFilter}
         ORDER BY "lockedAt", "id" FOR UPDATE SKIP LOCKED LIMIT 25
       ), quarantined AS (
         UPDATE "BackgroundJob" SET "status" = 'DEAD_LETTER',
           "failedAt" = NOW(), "lockedAt" = NULL, "updatedAt" = NOW(),
           "lastError" = 'FinalAttemptOutcomeUnknown'
         WHERE "id" IN (SELECT "id" FROM exhausted)
         RETURNING "id"
       )
       UPDATE "BackgroundJob" SET "status" = 'PROCESSING', "lockedAt" = NOW(), "attempts" = "attempts" + 1, "updatedAt" = NOW()
       WHERE "id" = (SELECT "id" FROM "BackgroundJob"
         WHERE (( "status" IN ('PENDING','RETRYING') AND "availableAt" <= NOW())
           OR ("status" = 'PROCESSING' AND "lockedAt" < NOW() - INTERVAL '5 minutes'))
           AND "attempts" < "maxAttempts"${typeFilter}
         ORDER BY "availableAt", "id" FOR UPDATE SKIP LOCKED LIMIT 1)
       RETURNING "id", "businessId", "type", "payload", "attempts", "maxAttempts", "correlationId", "actorId"`,
      ...(registeredOnly ? [[...this.handlers.keys()]] : []),
    )) as ClaimedJob[];
    const job = rows[0];
    if (!job) return false;
    const handler = this.handlers.get(job.type);
    if (!handler) {
      await this.fail(job, new Error("No registered handler"), false);
      return true;
    }
    try {
      await handler(job);
      const { count } = await this.db.backgroundJob.updateMany({
        where: { id: job.id, status: "PROCESSING", attempts: job.attempts },
        data: { status: "SUCCEEDED", completedAt: new Date(), lockedAt: null },
      });
      if (count === 0) return true;
      this.metrics.job(true);
      this.logger.log({
        event: "background_job_succeeded",
        tenantId: job.businessId,
        jobType: job.type,
        correlationId: job.correlationId,
        attempt: job.attempts,
      });
    } catch (error) {
      await this.fail(job, error, job.attempts < job.maxAttempts);
    }
    return true;
  }
  private async fail(job: ClaimedJob, error: unknown, retry: boolean) {
    const delayMs = Math.min(60_000, 1000 * 2 ** Math.max(0, job.attempts - 1));
    const { count } = await this.db.backgroundJob.updateMany({
      where: { id: job.id, status: "PROCESSING", attempts: job.attempts },
      data: retry
        ? {
            status: "RETRYING",
            availableAt: new Date(Date.now() + delayMs),
            lockedAt: null,
            lastError: sanitizeError(error),
          }
        : {
            status: "DEAD_LETTER",
            failedAt: new Date(),
            lockedAt: null,
            lastError: sanitizeError(error),
          },
    });
    if (count === 0) return;
    this.metrics.job(false);
    if (retry) this.metrics.retry();
    this.logger[retry ? "warn" : "error"]({
      event: retry ? "background_job_retry" : "background_job_dead_letter",
      tenantId: job.businessId,
      jobType: job.type,
      correlationId: job.correlationId,
      attempt: job.attempts,
      error: sanitizeTelemetry({
        name: error instanceof Error ? error.name : "UnknownError",
      }),
    });
  }
}
