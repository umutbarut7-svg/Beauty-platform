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
import { MonetizationService } from "./monetization.service.js";
const id = (v: unknown): v is string =>
  typeof v === "string" && /^[A-Za-z0-9_-]{1,128}$/.test(v);
const amount = (v: unknown): v is string =>
  typeof v === "string" && /^(0|[1-9]\d{0,17})$/.test(v);
type Command =
  | { kind: "open"; amountMinor: string; lastClosedId?: string | null }
  | {
      kind: "close";
      shiftId: string;
      countedMinor: string;
      varianceReason: string;
    }
  | {
      kind: "movement";
      shiftId: string;
      direction: "IN" | "OUT";
      amountMinor: string;
      reason: string;
    };
export function parseCashRecoveryCommand(value: unknown): Command {
  if (!value || typeof value !== "object" || Array.isArray(value))
    throw new BadRequestException("Invalid cash recovery command");
  const v = value as Record<string, unknown>;
  const keys = Object.keys(v).sort().join(",");
  if (
    v.kind === "open" &&
    keys === "amountMinor,kind,lastClosedId" &&
    amount(v.amountMinor) &&
    (v.lastClosedId === null || id(v.lastClosedId))
  )
    return {
      kind: "open",
      amountMinor: v.amountMinor,
      lastClosedId: v.lastClosedId,
    };
  if (v.kind === "open" && keys === "amountMinor,kind" && amount(v.amountMinor))
    return { kind: "open", amountMinor: v.amountMinor };
  if (
    v.kind === "close" &&
    keys === "countedMinor,kind,shiftId,varianceReason" &&
    id(v.shiftId) &&
    amount(v.countedMinor) &&
    typeof v.varianceReason === "string" &&
    v.varianceReason === v.varianceReason.trim() &&
    v.varianceReason.length <= 500
  )
    return {
      kind: "close",
      shiftId: v.shiftId,
      countedMinor: v.countedMinor,
      varianceReason: v.varianceReason,
    };
  if (
    v.kind === "movement" &&
    keys === "amountMinor,direction,kind,reason,shiftId" &&
    id(v.shiftId) &&
    (v.direction === "IN" || v.direction === "OUT") &&
    amount(v.amountMinor) &&
    v.amountMinor !== "0" &&
    typeof v.reason === "string" &&
    v.reason.trim() &&
    v.reason === v.reason.trim() &&
    v.reason.length <= 500
  )
    return {
      kind: "movement",
      shiftId: v.shiftId,
      direction: v.direction,
      amountMinor: v.amountMinor,
      reason: v.reason,
    };
  throw new BadRequestException("Invalid cash recovery command");
}
const pending = ["PREPARED", "DISPATCHED"];
type Row = {
  id: string;
  businessId: string;
  actorId: string;
  requestId: string;
  command: Prisma.JsonValue;
  status: string;
  createdAt: Date;
};
function receipt(row: Row) {
  return {
    id: row.id,
    businessId: row.businessId,
    actorId: row.actorId,
    requestId: row.requestId,
    command: parseCashRecoveryCommand(row.command),
    status: row.status,
    createdAt: row.createdAt,
  };
}
@Injectable()
export class CashRecoveryService {
  constructor(
    @Inject(PRISMA_SERVICE) private readonly db: PrismaService,
    private readonly permissions: PermissionsService,
    private readonly cash: MonetizationService,
  ) {}
  private scope(user: AuthenticatedUser, businessId: string) {
    return { businessId, actorId: user.id };
  }
  async pending(user: AuthenticatedUser, businessId: string) {
    await this.permissions.assertBusinessAccess(
      user,
      businessId,
      "financial:manage",
    );
    return this.db.$transaction(
      async (tx: PrismaService) => {
        const scope = this.scope(user, businessId);
        const [row, completed] = await Promise.all([
          tx.cashRecoveryOperation.findFirst({
            where: { ...scope, status: { in: pending } },
          }),
          tx.cashRecoveryOperation.findMany({
            where: { ...scope, domain: "CASH", status: "COMPLETED" },
            orderBy: [{ updatedAt: "desc" }, { id: "desc" }],
            take: 10,
          }),
        ]);
        return {
          businessId,
          actorId: user.id,
          operation: row?.domain === "CASH" ? receipt(row) : null,
          blockedByOtherDomain: !!row && row.domain !== "CASH",
          completed: completed.map(receipt),
        };
      },
      { isolationLevel: Prisma.TransactionIsolationLevel.RepeatableRead },
    );
  }
  async prepare(
    user: AuthenticatedUser,
    businessId: string,
    requestId: string,
    input: unknown,
  ) {
    await this.permissions.assertBusinessAccess(
      user,
      businessId,
      "financial:manage",
    );
    if (!id(requestId))
      throw new BadRequestException("Invalid recovery request");
    const command = parseCashRecoveryCommand(input),
      scope = this.scope(user, businessId);
    return this.db.$transaction(
      async (tx: PrismaService) => {
        await tx.$queryRawUnsafe(
          "SELECT pg_advisory_xact_lock(hashtext($1))::text",
          JSON.stringify(["cash-recovery", businessId, user.id]),
        );
        const previous = await tx.cashRecoveryOperation.findUnique({
          where: { businessId_actorId_requestId: { ...scope, requestId } },
        });
        if (previous) {
          if (
            previous.domain !== "CASH" ||
            JSON.stringify(parseCashRecoveryCommand(previous.command)) !==
              JSON.stringify(command)
          )
            throw new ConflictException("Recovery request already used");
          return receipt(previous);
        }
        if (
          await tx.cashRecoveryOperation.findFirst({
            where: { ...scope, status: { in: pending } },
          })
        )
          throw new ConflictException(
            "Resolve the existing cash operation first",
          );
        const business = await tx.business.findUnique({
          where: { id: businessId },
          select: { currency: true },
        });
        if (business?.currency !== "TRY")
          throw new ConflictException("Cash recovery supports TRY pilot only");
        if (command.kind !== "open") {
          const shift = await tx.cashShift.findFirst({
            where: {
              id: command.shiftId,
              businessId,
              currency: "TRY",
              openBusinessId: businessId,
            },
          });
          if (!shift) throw new ConflictException("Cash shift not open");
        } else if (
          await tx.cashShift.findFirst({
            where: { businessId, openBusinessId: businessId },
          })
        ) {
          throw new ConflictException("Cash shift already open");
        }
        return receipt(
          await tx.cashRecoveryOperation.create({
            data: { ...scope, requestId, command },
          }),
        );
      },
      { isolationLevel: Prisma.TransactionIsolationLevel.ReadCommitted },
    );
  }
  async execute(
    user: AuthenticatedUser,
    businessId: string,
    operationId: string,
  ) {
    await this.permissions.assertBusinessAccess(
      user,
      businessId,
      "financial:manage",
    );
    const scope = {
      ...this.scope(user, businessId),
      id: operationId,
      domain: "CASH",
    };
    const row = await this.db.cashRecoveryOperation.findFirst({ where: scope });
    if (!row) throw new NotFoundException("Cash recovery operation not found");
    if (row.status === "COMPLETED") return receipt(row);
    if (!pending.includes(row.status))
      throw new ConflictException("Operation not executable");
    const command = parseCashRecoveryCommand(row.command);
    if (command.kind === "open" && command.lastClosedId !== undefined) {
      // This path commits the journal and opening together. A changed
      // closing balance leaves a cancellable PREPARED record, never a hold.
      await this.cash.openCashShift(
        user,
        businessId,
        command.amountMinor,
        "TRY",
        row.requestId,
        { operationId, lastClosedId: command.lastClosedId },
      );
      const completed = await this.db.cashRecoveryOperation.findFirst({
        where: { ...scope, status: "COMPLETED" },
      });
      if (!completed)
        throw new ConflictException("Recovery completion unavailable");
      return receipt(completed);
    }
    // Claim before dispatch. A lost response leaves a durable hold. Concurrent
    // resumes use the underlying immutable request key / closing identity.
    const marked = await this.db.cashRecoveryOperation.updateMany({
      where: { ...scope, status: { in: pending } },
      data: { status: "DISPATCHED" },
    });
    if (!marked.count)
      throw new ConflictException("Operation changed; refresh");
    if (command.kind === "open")
      await this.cash.openCashShift(
        user,
        businessId,
        command.amountMinor,
        "TRY",
        row.requestId,
      );
    else if (command.kind === "close")
      await this.cash.closeCashShift(
        user,
        businessId,
        command.shiftId,
        command.countedMinor,
        command.varianceReason,
      );
    else
      await this.cash.moveCashDrawer(user, businessId, command.shiftId, {
        direction: command.direction,
        amountMinor: command.amountMinor,
        reason: command.reason,
        requestId: row.requestId,
      });
    await this.db.cashRecoveryOperation.updateMany({
      where: { ...scope, status: "DISPATCHED" },
      data: { status: "COMPLETED" },
    });
    const final = await this.db.cashRecoveryOperation.findFirst({
      where: scope,
    });
    if (!final || final.status !== "COMPLETED")
      throw new ConflictException("Recovery completion unavailable");
    return receipt(final);
  }
  async cancelPrepared(
    user: AuthenticatedUser,
    businessId: string,
    operationId: string,
  ) {
    await this.permissions.assertBusinessAccess(
      user,
      businessId,
      "financial:manage",
    );
    // Never cancel an operation that may have reached financial mutation.
    const changed = await this.db.cashRecoveryOperation.updateMany({
      where: {
        ...this.scope(user, businessId),
        id: operationId,
        domain: "CASH",
        status: "PREPARED",
      },
      data: { status: "CANCELLED" },
    });
    if (!changed.count)
      throw new ConflictException(
        "Only undispatched operations may be cancelled",
      );
    return {
      businessId,
      actorId: user.id,
      id: operationId,
      status: "CANCELLED",
    };
  }
}
