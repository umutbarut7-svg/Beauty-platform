/* eslint-disable @typescript-eslint/consistent-type-imports */
import {
  BadRequestException,
  Body,
  ConflictException,
  Controller,
  Get,
  Header,
  Inject,
  Injectable,
  NotFoundException,
  Param,
  Post,
  Query,
} from "@nestjs/common";
import {
  type InvoiceHandoff,
  type InvoiceHandoffIssuance,
} from "@prisma/client";
import { IsString, Matches } from "class-validator";
import { DateTime } from "luxon";
import { CurrentUser } from "../auth/auth.decorators.js";
import type { AuthenticatedUser } from "../auth/auth.types.js";
import { PermissionsService } from "../auth/permissions.service.js";
import { ResourceIdPipe } from "../businesses/resource-id.pipe.js";
import { PRISMA_SERVICE } from "../database/database.tokens.js";
import type { PrismaService } from "../database/prisma.service.js";
import { AuditService } from "../infrastructure/audit.service.js";

class PrepareInvoiceDto {
  @IsString()
  @Matches(/^[A-Za-z0-9_-]{1,64}$/)
  ticketId!: string;
}

class ReportInvoiceDto {
  @IsString()
  @Matches(/^[A-Za-z0-9][A-Za-z0-9-]{7,63}$/)
  reference!: string;

  @IsString()
  @Matches(/^\d{4}-\d{2}-\d{2}$/)
  issuedDay!: string;

  @IsString()
  @Matches(/^[1-9]\d{0,17}$/)
  amountMinor!: string;
}

type Snapshot = { totalMinor: bigint; lines: InvoiceLine[] };
type InvoiceLine = { title: string; quantity: number; unitMinor: string };
type Handoff = InvoiceHandoff & { issuance: InvoiceHandoffIssuance | null };

function receipt(row: Handoff, snapshot: Snapshot) {
  const saleChanged =
    row.totalMinor !== snapshot.totalMinor ||
    JSON.stringify(
      (row.lines as InvoiceLine[]).map(({ title, quantity, unitMinor }) => [
        title,
        quantity,
        unitMinor,
      ]),
    ) !==
      JSON.stringify(
        snapshot.lines.map(({ title, quantity, unitMinor }) => [
          title,
          quantity,
          unitMinor,
        ]),
      );
  const issuance = row.issuance;
  return {
    ticketId: row.ticketId,
    currency: row.currency,
    totalMinor: row.totalMinor.toString(),
    lines: row.lines,
    saleChanged,
    external: issuance && {
      reference: issuance.reference,
      issuedDay: issuance.issuedDay,
      amountMinor: issuance.amountMinor.toString(),
    },
    reconciliation: issuance
      ? !saleChanged && issuance.amountMinor === row.totalMinor
        ? "MATCHED"
        : "DIFFERENT"
      : "PENDING",
  };
}

@Injectable()
export class InvoiceHandoffService {
  constructor(
    @Inject(PRISMA_SERVICE) private readonly db: PrismaService,
    private readonly permissions: PermissionsService,
    private readonly audit: AuditService,
  ) {}

  async read(user: AuthenticatedUser, businessId: string, ticketId: string) {
    await this.permissions.assertBusinessAccess(
      user,
      businessId,
      "financial:read",
    );
    const row: Handoff | null = await this.db.invoiceHandoff.findUnique({
      where: { businessId_ticketId: { businessId, ticketId } },
      include: { issuance: true },
    });
    return row
      ? receipt(row, await this.snapshot(this.db, businessId, ticketId))
      : null;
  }

  async write(
    user: AuthenticatedUser,
    businessId: string,
    ticketId: string,
    dto?: ReportInvoiceDto,
  ) {
    await this.permissions.assertBusinessAccess(
      user,
      businessId,
      "financial:manage",
    );
    return this.db.$transaction(async (tx: PrismaService) => {
      // Serialize duplicate ticket handoffs and reused references in the same business.
      await tx.$queryRawUnsafe(
        "SELECT pg_advisory_xact_lock(hashtext($1))::text",
        `invoice-handoff:${businessId}`,
      );
      const key = { businessId, ticketId };
      const row: Handoff | null = await tx.invoiceHandoff.findUnique({
        where: { businessId_ticketId: key },
        include: { issuance: true },
      });
      if (dto && !row) throw new NotFoundException("Invoice draft not found");
      const snapshot = await this.snapshot(tx, businessId, ticketId);
      if (!dto) {
        if (row) return receipt(row, snapshot);
        if (snapshot.totalMinor <= 0n || snapshot.totalMinor >= 10n ** 18n)
          throw new BadRequestException(
            "Ticket total is outside the invoice handoff range",
          );
        const draft: InvoiceHandoff = await tx.invoiceHandoff.create({
          data: { ...key, currency: "TRY", ...snapshot },
        });
        await this.record(tx, user, key, "prepared");
        return receipt({ ...draft, issuance: null }, snapshot);
      }
      const draft = row!;
      const reference = dto.reference.toUpperCase();
      const amountMinor = BigInt(dto.amountMinor);
      if (draft.issuance) {
        const prior = draft.issuance;
        if (
          prior.reference === reference &&
          prior.issuedDay === dto.issuedDay &&
          prior.amountMinor === amountMinor
        )
          return receipt(draft, snapshot);
        throw new ConflictException("External invoice is already recorded");
      }
      const tenant = await tx.business.findUnique({
        where: { id: businessId },
        select: { timezone: true },
      });
      const today = DateTime.now().setZone(tenant.timezone).toISODate();
      const issuedDay = DateTime.fromISO(dto.issuedDay, {
        zone: tenant.timezone,
      });
      if (
        !today ||
        issuedDay.toISODate() !== dto.issuedDay ||
        dto.issuedDay > today
      )
        throw new BadRequestException("Invalid external invoice day");
      if (
        await tx.invoiceHandoffIssuance.findUnique({
          where: { businessId_reference: { businessId, reference } },
          select: { ticketId: true },
        })
      )
        throw new ConflictException("External reference is already recorded");
      const issuance: InvoiceHandoffIssuance =
        await tx.invoiceHandoffIssuance.create({
          data: { ...key, reference, issuedDay: dto.issuedDay, amountMinor },
        });
      await this.record(tx, user, key, "external_recorded");
      return receipt({ ...draft, issuance }, snapshot);
    });
  }

  private async snapshot(
    tx: PrismaService,
    businessId: string,
    ticketId: string,
  ): Promise<Snapshot> {
    const ticket = await tx.appointmentTicket.findUnique({
      where: { businessId_id: { businessId, id: ticketId } },
      select: {
        currency: true,
        lines: {
          orderBy: { position: "asc" },
          select: {
            label: true,
            quantity: true,
            unitAmountMinor: true,
            returns: { select: { quantity: true } },
          },
        },
      },
    });
    if (!ticket) throw new NotFoundException("Ticket not found");
    if (ticket.currency !== "TRY")
      throw new BadRequestException("Invoice handoff requires a TRY ticket");
    const lines: InvoiceLine[] = [];
    let totalMinor = 0n;
    for (const line of ticket.lines) {
      const returned = line.returns.reduce(
        (sum: number, entry: { quantity: number }) => sum + entry.quantity,
        0,
      );
      const quantity = line.quantity - returned;
      if (quantity < 0)
        throw new ConflictException("Ticket quantities require review");
      if (quantity === 0) continue;
      lines.push({
        title: line.label,
        quantity,
        unitMinor: line.unitAmountMinor.toString(),
      });
      totalMinor += line.unitAmountMinor * BigInt(quantity);
    }
    return { totalMinor, lines };
  }

  private record(
    tx: PrismaService,
    user: AuthenticatedUser,
    key: { businessId: string; ticketId: string },
    action: "prepared" | "external_recorded",
  ) {
    return this.audit.record(
      {
        businessId: key.businessId,
        actorId: user.id,
        actorType: user.role,
        action: "financial.invoice_handoff." + action,
        resourceType: "AppointmentTicket",
        resourceId: key.ticketId,
        result: "SUCCEEDED",
      },
      tx,
    );
  }
}

@Controller("businesses/:businessId/financial/invoice-handoffs")
export class InvoiceHandoffController {
  constructor(private readonly service: InvoiceHandoffService) {}

  @Get()
  @Header("Cache-Control", "no-store")
  async read(
    @CurrentUser() user: AuthenticatedUser,
    @Param("businessId", ResourceIdPipe) businessId: string,
    @Query("ticketId", ResourceIdPipe) ticketId: string,
  ) {
    return { handoff: await this.service.read(user, businessId, ticketId) };
  }

  @Post()
  @Header("Cache-Control", "no-store")
  prepare(
    @CurrentUser() user: AuthenticatedUser,
    @Param("businessId", ResourceIdPipe) businessId: string,
    @Body() dto: PrepareInvoiceDto,
  ) {
    return this.service.write(user, businessId, dto.ticketId);
  }

  @Post(":ticketId/issued")
  @Header("Cache-Control", "no-store")
  report(
    @CurrentUser() user: AuthenticatedUser,
    @Param("businessId", ResourceIdPipe) businessId: string,
    @Param("ticketId", ResourceIdPipe) ticketId: string,
    @Body() dto: ReportInvoiceDto,
  ) {
    return this.service.write(user, businessId, ticketId, dto);
  }
}
