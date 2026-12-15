/* eslint-disable @typescript-eslint/consistent-type-imports */
import {
  BadRequestException,
  ConflictException,
  Inject,
  Injectable,
  NotFoundException,
} from "@nestjs/common";
import { salesTicket } from "@beauty-platform/types";
import { Prisma } from "@prisma/client";
import type { AuthenticatedUser } from "../auth/auth.types.js";
import { PermissionsService } from "../auth/permissions.service.js";
import { PRISMA_SERVICE } from "../database/database.tokens.js";
import type { PrismaService } from "../database/prisma.service.js";
import { MonetizationService } from "./monetization.service.js";
import { StaffEarningsService } from "./staff-earnings.service.js";
import { StaffPerformanceService } from "./staff-performance.service.js";
const id = (v: unknown): v is string =>
  typeof v === "string" && /^[A-Za-z0-9_-]{1,128}$/.test(v);
const amount = (v: unknown): v is string =>
  typeof v === "string" && /^[1-9]\d{0,17}$/.test(v);
const nonnegative = (v: unknown): v is string => v === "0" || amount(v);
const integer = (v: unknown, min: number, max: number): v is number =>
  typeof v === "number" && Number.isInteger(v) && v >= min && v <= max;
const obj = (v: unknown): Record<string, unknown> => {
  if (!v || typeof v !== "object" || Array.isArray(v))
    throw new BadRequestException("Invalid sales recovery command");
  return v as Record<string, unknown>;
};
const keys = (v: Record<string, unknown>, expected: string) =>
  Object.keys(v).sort().join(",") === expected;
export type StaffRecoveryCommand =
  | { kind: "staff-commission"; staffId: string; appointmentId: string }
  | { kind: "staff-rate"; staffId: string; basisPoints: number; reason: string }
  | {
      kind: "staff-bonus";
      staffId: string;
      amountMinor: string;
      reason: string;
    }
  | {
      kind: "staff-payment";
      staffId: string;
      earningId: string;
      amountMinor: string;
      method: "CASH" | "BANK_TRANSFER";
      reference: string;
    };
export type SalesCommand =
  | StaffRecoveryCommand
  | {
      kind: "collection";
      saleId: string;
      retail: boolean;
      method: "CASH" | "POS" | "BANK_TRANSFER";
      amountMinor: string;
    }
  | {
      kind: "ticket";
      discountPercent?: number;
      appointmentId: string | null;
      businessCustomerId: string | null;
      products: {
        productId: string;
        quantity: number;
        expectedRevision: number;
        expectedUnitAmountMinor: string;
      }[];
    }
  | {
      kind: "return";
      ticketId: string;
      position: number;
      quantity: number;
      restock: boolean;
      reason: string;
      waivedMinor: string;
      allocations: { originalEntryId: string; amountMinor: string }[];
    };
export function parseSalesCommand(input: unknown): SalesCommand {
  const v = obj(input);
  const reason = (value: unknown): value is string =>
    typeof value === "string" &&
    !!value.trim() &&
    value === value.trim() &&
    value.length <= 500;
  if (
    v.kind === "staff-commission" &&
    keys(v, "appointmentId,kind,staffId") &&
    id(v.staffId) &&
    id(v.appointmentId)
  )
    return { kind: v.kind, staffId: v.staffId, appointmentId: v.appointmentId };
  if (
    v.kind === "staff-rate" &&
    keys(v, "basisPoints,kind,reason,staffId") &&
    id(v.staffId) &&
    integer(v.basisPoints, 0, 10000) &&
    reason(v.reason)
  )
    return {
      kind: v.kind,
      staffId: v.staffId,
      basisPoints: v.basisPoints,
      reason: v.reason,
    };
  if (
    v.kind === "staff-bonus" &&
    keys(v, "amountMinor,kind,reason,staffId") &&
    id(v.staffId) &&
    amount(v.amountMinor) &&
    reason(v.reason)
  )
    return {
      kind: v.kind,
      staffId: v.staffId,
      amountMinor: v.amountMinor,
      reason: v.reason,
    };
  if (
    v.kind === "staff-payment" &&
    keys(v, "amountMinor,earningId,kind,method,reference,staffId") &&
    id(v.staffId) &&
    id(v.earningId) &&
    amount(v.amountMinor) &&
    (v.method === "CASH" || v.method === "BANK_TRANSFER") &&
    typeof v.reference === "string" &&
    !!v.reference.trim() &&
    v.reference === v.reference.trim().toUpperCase() &&
    v.reference.length <= 128
  )
    return {
      kind: v.kind,
      staffId: v.staffId,
      earningId: v.earningId,
      amountMinor: v.amountMinor,
      method: v.method,
      reference: v.reference,
    };
  if (
    v.kind === "collection" &&
    keys(v, "amountMinor,kind,method,retail,saleId") &&
    id(v.saleId) &&
    typeof v.retail === "boolean" &&
    (v.method === "CASH" ||
      v.method === "POS" ||
      v.method === "BANK_TRANSFER") &&
    amount(v.amountMinor)
  )
    return {
      kind: "collection",
      saleId: v.saleId,
      retail: v.retail,
      method: v.method,
      amountMinor: v.amountMinor,
    };
  if (
    v.kind === "ticket" &&
    (keys(v, "appointmentId,businessCustomerId,kind,products") ||
      (keys(
        v,
        "appointmentId,businessCustomerId,discountPercent,kind,products",
      ) &&
        integer(v.discountPercent, 1, 99))) &&
    (v.appointmentId === null || id(v.appointmentId)) &&
    (v.businessCustomerId === null ||
      (v.appointmentId === null && id(v.businessCustomerId))) &&
    Array.isArray(v.products) &&
    v.products.length <= 20 &&
    (v.appointmentId !== null || v.products.length > 0)
  ) {
    const products = v.products.map((raw: unknown) => {
      const p = obj(raw);
      if (
        !keys(
          p,
          "expectedRevision,expectedUnitAmountMinor,productId,quantity",
        ) ||
        !id(p.productId) ||
        !integer(p.quantity, 1, 1000) ||
        !integer(p.expectedRevision, 0, 2147483647) ||
        !amount(p.expectedUnitAmountMinor)
      )
        throw new BadRequestException("Invalid ticket quote");
      return {
        productId: p.productId,
        quantity: p.quantity,
        expectedRevision: p.expectedRevision,
        expectedUnitAmountMinor: p.expectedUnitAmountMinor,
      };
    });
    if (new Set(products.map((p) => p.productId)).size !== products.length)
      throw new BadRequestException("Duplicate product");
    return {
      kind: "ticket",
      appointmentId: v.appointmentId,
      ...(typeof v.discountPercent === "number"
        ? { discountPercent: v.discountPercent }
        : {}),
      businessCustomerId: v.businessCustomerId,
      products,
    };
  }
  if (
    v.kind === "return" &&
    keys(
      v,
      "allocations,kind,position,quantity,reason,restock,ticketId,waivedMinor",
    ) &&
    id(v.ticketId) &&
    integer(v.position, 1, 21) &&
    integer(v.quantity, 1, 1000) &&
    typeof v.restock === "boolean" &&
    typeof v.reason === "string" &&
    v.reason.trim() &&
    v.reason === v.reason.trim() &&
    v.reason.length <= 500 &&
    nonnegative(v.waivedMinor) &&
    Array.isArray(v.allocations) &&
    v.allocations.length <= 20
  ) {
    const allocations = v.allocations.map((raw: unknown) => {
      const p = obj(raw);
      if (
        !keys(p, "amountMinor,originalEntryId") ||
        !id(p.originalEntryId) ||
        !amount(p.amountMinor)
      )
        throw new BadRequestException("Invalid refund allocation");
      return { originalEntryId: p.originalEntryId, amountMinor: p.amountMinor };
    });
    if (
      new Set(allocations.map((p) => p.originalEntryId)).size !==
      allocations.length
    )
      throw new BadRequestException("Duplicate refund allocation");
    return {
      kind: "return",
      ticketId: v.ticketId,
      position: v.position,
      quantity: v.quantity,
      restock: v.restock,
      reason: v.reason,
      waivedMinor: v.waivedMinor,
      allocations,
    };
  }
  throw new BadRequestException("Invalid sales recovery command");
}
const pending = ["PREPARED", "DISPATCHED"];
type Row = {
  id: string;
  businessId: string;
  actorId: string;
  requestId: string;
  command: Prisma.JsonValue;
  status: string;
  resultId: string | null;
  createdAt: Date;
};
function receipt(row: Row) {
  if ((row.status === "COMPLETED") !== (row.resultId !== null))
    throw new ConflictException("Invalid recovery result");
  return {
    id: row.id,
    businessId: row.businessId,
    actorId: row.actorId,
    requestId: row.requestId,
    command: parseSalesCommand(row.command),
    status: row.status,
    resultId: row.resultId,
    createdAt: row.createdAt,
  };
}
@Injectable()
export class SalesRecoveryService {
  constructor(
    @Inject(PRISMA_SERVICE) private readonly db: PrismaService,
    private readonly permissions: PermissionsService,
    private readonly finance: MonetizationService,
    private readonly earnings: StaffEarningsService,
    private readonly performance: StaffPerformanceService,
  ) {}
  private scope(user: AuthenticatedUser, businessId: string) {
    return { businessId, actorId: user.id };
  }
  private async authorize(
    user: AuthenticatedUser,
    businessId: string,
    command?: SalesCommand,
  ) {
    await this.permissions.assertBusinessAccess(
      user,
      businessId,
      "financial:manage",
    );
    if (
      (command?.kind === "ticket" && command.products.length) ||
      (command?.kind === "return" && command.restock)
    )
      await this.permissions.assertBusinessAccess(
        user,
        businessId,
        "inventory:manage",
      );
    if (command?.kind === "ticket" && command.businessCustomerId)
      await this.permissions.assertBusinessAccess(
        user,
        businessId,
        "customer:read",
      );
  }
  async pending(user: AuthenticatedUser, businessId: string) {
    await this.authorize(user, businessId);
    const { row, completed } = await this.db.$transaction(
      async (tx: PrismaService) => {
        const scope = this.scope(user, businessId);
        const [row, completed] = await Promise.all([
          tx.cashRecoveryOperation.findFirst({
            where: { ...scope, status: { in: pending } },
          }),
          tx.cashRecoveryOperation.findMany({
            where: { ...scope, domain: "SALES", status: "COMPLETED" },
            orderBy: [{ updatedAt: "desc" }, { id: "desc" }],
            take: 10,
          }),
        ]);
        return { row, completed };
      },
      { isolationLevel: Prisma.TransactionIsolationLevel.RepeatableRead },
    );
    // Authorize after releasing the snapshot transaction to avoid taking a
    // second pooled DB connection while holding the first one.
    const visible = row?.domain === "SALES" ? row : null;
    if (visible)
      await this.authorize(
        user,
        businessId,
        parseSalesCommand(visible.command),
      );
    for (const item of completed)
      await this.authorize(user, businessId, parseSalesCommand(item.command));
    return {
      businessId,
      actorId: user.id,
      operation: visible ? receipt(visible) : null,
      blockedByOtherDomain: !!row && row.domain !== "SALES",
      completed: completed.map(receipt),
    };
  }
  async prepare(
    user: AuthenticatedUser,
    businessId: string,
    requestId: string,
    input: unknown,
  ) {
    const command = parseSalesCommand(input);
    await this.authorize(user, businessId, command);
    if (!id(requestId)) throw new BadRequestException("Invalid recovery key");
    const scope = this.scope(user, businessId);
    return this.db.$transaction(
      async (tx: PrismaService) => {
        // Same lock and partial unique index as cash recovery.
        await tx.$queryRawUnsafe(
          "SELECT pg_advisory_xact_lock(hashtext($1))::text",
          JSON.stringify(["cash-recovery", businessId, user.id]),
        );
        const previous = await tx.cashRecoveryOperation.findUnique({
          where: { businessId_actorId_requestId: { ...scope, requestId } },
        });
        if (previous) {
          if (
            previous.domain !== "SALES" ||
            JSON.stringify(parseSalesCommand(previous.command)) !==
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
            "Resolve the existing financial operation first",
          );
        const tenant = await tx.business.findUnique({
          where: { id: businessId },
          select: { currency: true },
        });
        if (tenant?.currency !== "TRY")
          throw new ConflictException("Sales recovery supports TRY pilot only");
        const appointmentId =
          command.kind === "collection" && !command.retail
            ? command.saleId
            : command.kind === "ticket"
              ? command.appointmentId
              : null;
        const ticketId =
          command.kind === "collection" && command.retail
            ? command.saleId
            : command.kind === "return"
              ? command.ticketId
              : null;
        if (
          appointmentId &&
          !(await tx.appointment.findFirst({
            where: {
              id: appointmentId,
              businessId,
              status: "COMPLETED",
              currency: "TRY",
            },
            select: { id: true },
          }))
        )
          throw new NotFoundException("Completed appointment not found");
        if (
          ticketId &&
          !(await tx.appointmentTicket.findFirst({
            where: {
              id: ticketId,
              businessId,
              currency: "TRY",
              ...(command.kind === "collection" ? { appointmentId: null } : {}),
            },
            select: { id: true },
          }))
        )
          throw new NotFoundException("Ticket not found");
        if (
          command.kind === "ticket" &&
          command.businessCustomerId &&
          !(await tx.businessCustomer.findFirst({
            where: {
              id: command.businessCustomerId,
              businessId,
              archivedAt: null,
            },
            select: { id: true },
          }))
        )
          throw new NotFoundException("Business customer not found");
        if ("staffId" in command) {
          const staff = await tx.staff.findFirst({
            where: {
              id: command.staffId,
              businessId,
              ...(command.kind === "staff-rate" ||
              command.kind === "staff-bonus"
                ? { isActive: true }
                : {}),
            },
            select: { id: true },
          });
          if (!staff) throw new NotFoundException("Staff member not found");
          if (
            command.kind === "staff-commission" &&
            !(await tx.appointment.findFirst({
              where: {
                id: command.appointmentId,
                businessId,
                staffId: command.staffId,
                status: "COMPLETED",
                currency: "TRY",
              },
              select: { id: true },
            }))
          )
            throw new NotFoundException(
              "Completed staff appointment not found",
            );
          if (command.kind === "staff-payment") {
            const rows: Array<{ id: string }> = await tx.$queryRawUnsafe(
              'SELECT id FROM "StaffEarning" WHERE "businessId"=$1 AND "staffId"=$2 AND id=$3 AND currency=$4 AND "amountMinor"=$5',
              businessId,
              command.staffId,
              command.earningId,
              "TRY",
              BigInt(command.amountMinor),
            );
            if (!rows.length)
              throw new NotFoundException("Matching staff earning not found");
          }
        }
        return receipt(
          await tx.cashRecoveryOperation.create({
            data: { ...scope, domain: "SALES", requestId, command },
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
    await this.authorize(user, businessId);
    const scope = {
      ...this.scope(user, businessId),
      id: operationId,
      domain: "SALES",
    };
    const row = await this.db.cashRecoveryOperation.findFirst({ where: scope });
    if (!row) throw new NotFoundException("Sales recovery operation not found");
    const command = parseSalesCommand(row.command);
    await this.authorize(user, businessId, command);
    if (row.status === "COMPLETED") return receipt(row);
    if (!pending.includes(row.status))
      throw new ConflictException("Operation not executable");
    const marked = await this.db.cashRecoveryOperation.updateMany({
      where: { ...scope, status: { in: pending } },
      data: { status: "DISPATCHED" },
    });
    if (!marked.count)
      throw new ConflictException("Operation changed; refresh");
    // Stable server-generated key, never a new key on replay.
    const key = "sales-" + row.id;
    let resultId: string;
    if (command.kind === "collection") {
      const r = await this.finance.collectAppointment(
        user,
        businessId,
        command.saleId,
        command.method,
        command.amountMinor,
        key,
        command.retail,
        "TRY",
      );
      if (
        r.businessId !== businessId ||
        r.currency !== "TRY" ||
        r.amountMinor !== command.amountMinor ||
        r.method !== command.method ||
        (command.retail ? r.ticketId : r.appointmentId) !== command.saleId
      )
        throw new ConflictException("Collection receipt mismatch");
      resultId = r.id;
    } else if (command.kind === "ticket") {
      const r = command.appointmentId
        ? await this.finance.createAppointmentTicket(
            user,
            businessId,
            command.appointmentId,
            command.products,
            "TRY",
            ...(command.discountPercent
              ? ([command.discountPercent] as const)
              : ([] as const)),
          )
        : await this.finance.createRetailTicket(
            user,
            businessId,
            {
              products: command.products,
              ...(command.discountPercent
                ? { discountPercent: command.discountPercent }
                : {}),
              currency: "TRY",
              requestId: key,
              ...(command.businessCustomerId
                ? { businessCustomerId: command.businessCustomerId }
                : {}),
            },
            "TRY",
          );
      const ticket = r.ticket,
        products = ticket.lines.filter((l) => l.kind === "PRODUCT");
      if (
        ticket.discountPercent !== command.discountPercent ||
        ticket.businessId !== businessId ||
        ticket.currency !== "TRY" ||
        ticket.appointmentId !== command.appointmentId ||
        (command.appointmentId === null &&
          (ticket.retailRequestId !== key ||
            ticket.businessCustomerId !== command.businessCustomerId)) ||
        products.length !== command.products.length ||
        command.products.some(
          (p) =>
            !products.some(
              (l) =>
                l.referenceId === p.productId &&
                l.quantity === p.quantity &&
                l.unitAmountMinor ===
                  salesTicket.discountedUnit(
                    p.expectedUnitAmountMinor,
                    command.discountPercent,
                  ),
            ),
        )
      )
        throw new ConflictException("Ticket receipt mismatch");
      resultId = ticket.id;
    } else if (command.kind === "return") {
      const r = await this.finance.returnTicketLine(
        user,
        businessId,
        command.ticketId,
        command.position,
        {
          requestId: key,
          quantity: command.quantity,
          restock: command.restock,
          reason: command.reason,
          allocations: command.allocations,
        },
        { currency: "TRY", waivedMinor: command.waivedMinor },
      );
      if (
        r.businessId !== businessId ||
        r.ticketId !== command.ticketId ||
        r.position !== command.position ||
        r.quantity !== command.quantity ||
        r.restocked !== command.restock ||
        r.waivedMinor !== command.waivedMinor
      )
        throw new ConflictException("Return receipt mismatch");
      resultId = r.id;
    } else if (command.kind === "staff-rate") {
      const r = await this.performance.recordRate(
        user,
        businessId,
        command.staffId,
        {
          basisPoints: command.basisPoints,
          reason: command.reason,
          requestId: key,
        },
      );
      if (
        r.businessId !== businessId ||
        r.staffId !== command.staffId ||
        r.actorId !== user.id ||
        r.requestId !== key ||
        r.basisPoints !== command.basisPoints ||
        r.reason !== command.reason
      )
        throw new ConflictException("Staff rate receipt mismatch");
      resultId = r.id;
    } else {
      const r =
        command.kind === "staff-commission"
          ? await this.earnings.commission(
              user,
              businessId,
              command.staffId,
              command.appointmentId,
              "TRY",
            )
          : command.kind === "staff-bonus"
            ? await this.earnings.bonus(user, businessId, command.staffId, {
                amountMinor: command.amountMinor,
                currency: "TRY",
                reason: command.reason,
                requestId: key,
              })
            : await this.earnings.payment(
                user,
                businessId,
                command.staffId,
                command.earningId,
                { method: command.method, reference: command.reference },
                { currency: "TRY", amountMinor: command.amountMinor },
              );
      if (
        r.businessId !== businessId ||
        r.staffId !== command.staffId ||
        r.currency !== "TRY" ||
        (command.kind === "staff-commission" &&
          r.appointmentId !== command.appointmentId) ||
        (command.kind === "staff-bonus" &&
          (r.appointmentId !== null ||
            r.actorId !== user.id ||
            r.amountMinor !== command.amountMinor ||
            r.reason !== command.reason)) ||
        (command.kind === "staff-payment" &&
          (r.id !== command.earningId ||
            r.amountMinor !== command.amountMinor ||
            r.payment?.actorId !== user.id ||
            r.payment.method !== command.method ||
            r.payment.reference !== command.reference))
      )
        throw new ConflictException("Staff earning receipt mismatch");
      resultId = r.id;
    }
    if (!id(resultId))
      throw new ConflictException("Recovery receipt ID invalid");
    await this.db.cashRecoveryOperation.updateMany({
      where: { ...scope, status: "DISPATCHED" },
      data: { status: "COMPLETED", resultId },
    });
    const final = await this.db.cashRecoveryOperation.findFirst({
      where: scope,
    });
    if (!final || final.status !== "COMPLETED" || final.resultId !== resultId)
      throw new ConflictException("Recovery completion unavailable");
    return receipt(final);
  }
  async cancelPrepared(
    user: AuthenticatedUser,
    businessId: string,
    operationId: string,
  ) {
    await this.authorize(user, businessId);
    const changed = await this.db.cashRecoveryOperation.updateMany({
      where: {
        ...this.scope(user, businessId),
        id: operationId,
        domain: "SALES",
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
