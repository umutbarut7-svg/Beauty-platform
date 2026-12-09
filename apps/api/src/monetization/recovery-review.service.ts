/* eslint-disable @typescript-eslint/consistent-type-imports */
import {
  BadRequestException,
  ConflictException,
  Inject,
  Injectable,
  NotFoundException,
} from "@nestjs/common";
import { Prisma } from "@prisma/client";
import type { AuthenticatedUser } from "../auth/auth.types.js";
import { PermissionsService } from "../auth/permissions.service.js";
import { PRISMA_SERVICE } from "../database/database.tokens.js";
import type { PrismaService } from "../database/prisma.service.js";
import { recoveryEvidence } from "./recovery-evidence.js";
const id = (v: unknown): v is string =>
  typeof v === "string" && /^[A-Za-z0-9_-]{1,128}$/.test(v);
const pending = ["PREPARED", "DISPATCHED"];
const reasons = [
  "OPERATOR_UNAVAILABLE",
  "DUPLICATE_PREPARATION",
  "ENTRY_CORRECTION",
] as const;
export type ReviewReason = (typeof reasons)[number];
type Row = {
  id: string;
  businessId: string;
  actorId: string;
  domain: string;
  status: string;
  command: Prisma.JsonValue;
  createdAt: Date;
  updatedAt: Date;
};
function summary(row: Row) {
  const c = row.command;
  const kind =
    c &&
    typeof c === "object" &&
    !Array.isArray(c) &&
    typeof c.kind === "string"
      ? c.kind
      : "UNKNOWN";
  // Do not expose customer identifiers, payment references, or free-text notes
  // from another operator's journal in a supervisory queue.
  return {
    id: row.id,
    businessId: row.businessId,
    actorId: row.actorId,
    domain: row.domain,
    kind,
    status: row.status,
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
  };
}
@Injectable()
export class RecoveryReviewService {
  constructor(
    @Inject(PRISMA_SERVICE) private readonly db: PrismaService,
    private readonly permissions: PermissionsService,
  ) {}
  private async authorize(
    user: AuthenticatedUser,
    businessId: string,
    tx: PrismaService,
  ) {
    await this.permissions.assertBusinessAccess(
      user,
      businessId,
      "financial:manage",
      tx,
    );
    await this.permissions.assertBusinessAccess(
      user,
      businessId,
      "member:manage",
      tx,
    );
  }
  async queue(user: AuthenticatedUser, businessId: string, after?: string) {
    if (after !== undefined && !id(after))
      throw new BadRequestException("Invalid review cursor");
    return this.db.$transaction(
      async (tx: PrismaService) => {
        await this.authorize(user, businessId, tx);
        const scope = { businessId, status: { in: pending } };
        const anchor = after
          ? await tx.cashRecoveryOperation.findFirst({
              where: { id: after, businessId },
              select: { id: true, createdAt: true },
            })
          : null;
        if (after && !anchor)
          throw new NotFoundException("Review cursor not found");
        const rows = await tx.cashRecoveryOperation.findMany({
          where: {
            ...scope,
            ...(anchor
              ? {
                  OR: [
                    { createdAt: { lt: anchor.createdAt } },
                    { createdAt: anchor.createdAt, id: { lt: anchor.id } },
                  ],
                }
              : {}),
          },
          orderBy: [{ createdAt: "desc" }, { id: "desc" }],
          take: 31,
        });
        return {
          businessId,
          items: rows.slice(0, 30).map(summary),
          nextCursor: rows.length > 30 ? rows[29]!.id : null,
        };
      },
      { isolationLevel: Prisma.TransactionIsolationLevel.RepeatableRead },
    );
  }
  async inspect(
    user: AuthenticatedUser,
    businessId: string,
    operationId: string,
  ) {
    if (!id(operationId)) throw new BadRequestException("Invalid operation ID");
    return this.db.$transaction(
      async (tx: PrismaService) => {
        await this.authorize(user, businessId, tx);
        const row = await tx.cashRecoveryOperation.findFirst({
          where: { businessId, id: operationId, status: "DISPATCHED" },
        });
        if (!row)
          throw new NotFoundException(
            "Dispatched recovery operation not found",
          );
        return {
          businessId,
          id: operationId,
          ...(await recoveryEvidence(tx, row)),
          source: "INTERNAL_RECORDS_ONLY",
        };
      },
      { isolationLevel: Prisma.TransactionIsolationLevel.RepeatableRead },
    );
  }
  async resolveRecorded(
    user: AuthenticatedUser,
    businessId: string,
    operationId: string,
    expectedResultId: string,
  ) {
    if (!id(operationId) || !id(expectedResultId))
      throw new BadRequestException("Invalid recovery evidence identity");
    return this.db.$transaction(
      async (tx: PrismaService) => {
        await this.authorize(user, businessId, tx);
        // Lock only the recovery row. Financial writes are never dispatched here.
        await tx.$queryRawUnsafe(
          'SELECT id FROM "CashRecoveryOperation" WHERE "businessId"=$1 AND id=$2 FOR UPDATE',
          businessId,
          operationId,
        );
        const row = await tx.cashRecoveryOperation.findFirst({
          where: { businessId, id: operationId },
        });
        if (!row) throw new NotFoundException("Recovery operation not found");
        if (row.status !== "DISPATCHED")
          throw new ConflictException("Operation not dispatched; refresh");
        const evidence = await recoveryEvidence(tx, row);
        if (
          evidence.status !== "RECORDED" ||
          evidence.resultId !== expectedResultId
        )
          throw new ConflictException("Exact positive evidence required");
        const changed = await tx.cashRecoveryOperation.updateMany({
          where: { businessId, id: operationId, status: "DISPATCHED" },
          data: { status: "COMPLETED", resultId: evidence.resultId },
        });
        if (changed.count !== 1)
          throw new ConflictException("Recovery operation changed");
        await tx.auditLog.create({
          data: {
            businessId,
            actorId: user.id,
            actorType: "USER",
            action: "FINANCIAL_RECOVERY_CONFIRMED_RECORDED",
            resourceType: "CashRecoveryOperation",
            resourceId: operationId,
            result: "SUCCEEDED",
            metadata: {
              originalActorId: row.actorId,
              domain: row.domain,
              resultId: evidence.resultId,
              source: "INTERNAL_RECORDS_ONLY",
            },
          },
        });
        return {
          businessId,
          id: operationId,
          status: "COMPLETED",
          resultId: evidence.resultId,
          source: "INTERNAL_RECORDS_ONLY",
        };
      },
      { isolationLevel: Prisma.TransactionIsolationLevel.RepeatableRead },
    );
  }
  async cancelPrepared(
    user: AuthenticatedUser,
    businessId: string,
    operationId: string,
    reason: ReviewReason,
  ) {
    if (!id(operationId) || !reasons.includes(reason))
      throw new BadRequestException("Invalid review cancellation");
    return this.db.$transaction(
      async (tx: PrismaService) => {
        await this.authorize(user, businessId, tx);
        const row = await tx.cashRecoveryOperation.findFirst({
          where: { businessId, id: operationId },
        });
        if (!row) throw new NotFoundException("Recovery operation not found");
        if (row.status !== "PREPARED")
          throw new ConflictException(
            "Dispatched operations require financial evidence; cannot cancel",
          );
        // CAS competes with the original operator's dispatch. Audit and cancel
        // commit together; a failed audit must roll back the cancellation.
        const changed = await tx.cashRecoveryOperation.updateMany({
          where: { businessId, id: operationId, status: "PREPARED" },
          data: { status: "CANCELLED" },
        });
        if (changed.count !== 1)
          throw new ConflictException("Recovery operation changed");
        await tx.auditLog.create({
          data: {
            businessId,
            actorId: user.id,
            actorType: "USER",
            action: "FINANCIAL_RECOVERY_CANCEL_PREPARED",
            resourceType: "CashRecoveryOperation",
            resourceId: operationId,
            result: "SUCCEEDED",
            metadata: {
              originalActorId: row.actorId,
              domain: row.domain,
              reason,
            },
          },
        });
        return { businessId, id: operationId, status: "CANCELLED", reason };
      },
      { isolationLevel: Prisma.TransactionIsolationLevel.ReadCommitted },
    );
  }
}
