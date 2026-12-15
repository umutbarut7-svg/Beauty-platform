/* eslint-disable @typescript-eslint/consistent-type-imports */
import { createHash } from "node:crypto";
import {
  BadRequestException,
  ConflictException,
  Inject,
  Injectable,
  NotFoundException,
} from "@nestjs/common";
import { Prisma, type ExternalTenderLink } from "@prisma/client";
import { DateTime } from "luxon";
import type { AuthenticatedUser } from "../auth/auth.types.js";
import { PermissionsService } from "../auth/permissions.service.js";
import { PRISMA_SERVICE } from "../database/database.tokens.js";
import type { PrismaService } from "../database/prisma.service.js";
type Method = "POS" | "BANK_TRANSFER";
type Scope = { day: string; method: Method };
type LinkInput = Scope & {
  requestId: string;
  ledgerEntryId: string;
  sourceAlias: string;
  reference: string;
  type: "CHARGE" | "REFUND";
  amountMinor: string;
};
const id = (v: unknown): v is string =>
  typeof v === "string" && /^[A-Za-z0-9_-]{1,128}$/.test(v);
const token = (v: unknown): v is string =>
  typeof v === "string" && /^[A-Z0-9_-]{3,64}$/.test(v);
const provenance = "OPERATOR_ATTESTED_UNVERIFIED" as const;
const receipt = (r: ExternalTenderLink) => ({
  id: r.id,
  businessId: r.businessId,
  ledgerEntryId: r.ledgerEntryId,
  requestId: r.requestId,
  method: r.method,
  currency: r.currency,
  type: r.type,
  amountMinor: r.amountMinor.toString(),
  day: r.day,
  timezone: r.timezone,
  status: r.status,
  provenance,
  createdAt: r.createdAt,
  revokedAt: r.revokedAt,
});
export function externalReferenceHash(
  businessId: string,
  method: Method,
  sourceAlias: string,
  reference: string,
) {
  if (!token(sourceAlias) || !token(reference))
    throw new BadRequestException("Invalid opaque statement reference");
  return createHash("sha256")
    .update(
      JSON.stringify([
        "external-tender-v1",
        businessId,
        method,
        sourceAlias,
        reference,
      ]),
    )
    .digest("hex");
}
@Injectable()
export class TenderLinkService {
  constructor(
    @Inject(PRISMA_SERVICE) private readonly db: PrismaService,
    private readonly permissions: PermissionsService,
  ) {}
  private async period(tx: PrismaService, businessId: string, input: Scope) {
    if (
      !/^\d{4}-\d{2}-\d{2}$/.test(input.day) ||
      !["POS", "BANK_TRANSFER"].includes(input.method)
    )
      throw new BadRequestException("Invalid statement day or method");
    const tenant = await tx.business.findUnique({
      where: { id: businessId },
      select: { timezone: true },
    });
    if (!tenant) throw new NotFoundException("Business not found");
    const start = DateTime.fromISO(input.day, {
        zone: tenant.timezone,
      }).startOf("day"),
      end = start.plus({ days: 1 });
    if (
      !start.isValid ||
      start.toISODate() !== input.day ||
      end > DateTime.now()
    )
      throw new BadRequestException("Only completed local days supported");
    return {
      timezone: tenant.timezone as string,
      where: {
        businessId,
        currency: "TRY",
        tenderMethod: input.method,
        type: { in: ["CHARGE" as const, "REFUND" as const] },
        createdAt: { gte: start.toJSDate(), lt: end.toJSDate() },
      },
    };
  }
  async list(
    user: AuthenticatedUser,
    businessId: string,
    input: Scope,
    after?: string,
  ) {
    if (after !== undefined && !id(after))
      throw new BadRequestException("Invalid statement cursor");
    return this.db.$transaction(
      async (tx: PrismaService) => {
        await this.permissions.assertBusinessAccess(
          user,
          businessId,
          "financial:read",
          tx,
        );
        const { where, timezone } = await this.period(tx, businessId, input);
        const anchor = after
          ? await tx.effectiveLedgerEntry.findFirst({
              where: { ...where, id: after },
              select: { id: true, createdAt: true },
            })
          : null;
        if (after && !anchor)
          throw new NotFoundException("Statement cursor not found");
        const rows: Array<{
          id: string;
          type: string;
          amountMinor: bigint;
          createdAt: Date;
        }> = await tx.effectiveLedgerEntry.findMany({
          where: {
            ...where,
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
          select: { id: true, type: true, amountMinor: true, createdAt: true },
        });
        const page = rows.slice(0, 30);
        const links = await tx.externalTenderLink.findMany({
          where: {
            businessId,
            status: "ACTIVE",
            ledgerEntryId: { in: page.map((r) => r.id) },
          },
        });
        return {
          businessId,
          day: input.day,
          method: input.method,
          currency: "TRY",
          timezone,
          provenance,
          items: page.map((r) => {
            const link = links.find((l) => l.ledgerEntryId === r.id);
            const consistent =
              link &&
              link.day === input.day &&
              link.timezone === timezone &&
              link.method === input.method &&
              link.currency === "TRY" &&
              link.type === r.type &&
              link.amountMinor === r.amountMinor;
            return {
              id: r.id,
              type: r.type,
              amountMinor: r.amountMinor.toString(),
              createdAt: r.createdAt,
              link: link ? receipt(link) : null,
              linkStatus: !link
                ? "UNLINKED"
                : consistent
                  ? "MANUALLY_LINKED"
                  : "REVIEW_REQUIRED",
            };
          }),
          nextCursor: rows.length > 30 ? page[29]!.id : null,
        };
      },
      { isolationLevel: Prisma.TransactionIsolationLevel.RepeatableRead },
    );
  }
  async link(user: AuthenticatedUser, businessId: string, input: LinkInput) {
    if (
      !id(input.requestId) ||
      !id(input.ledgerEntryId) ||
      !["CHARGE", "REFUND"].includes(input.type) ||
      !/^[1-9]\d{0,17}$/.test(input.amountMinor)
    )
      throw new BadRequestException("Invalid link input");
    const referenceHash = externalReferenceHash(
        businessId,
        input.method,
        input.sourceAlias,
        input.reference,
      ),
      amount = BigInt(input.amountMinor);
    return this.db.$transaction(
      async (tx: PrismaService) => {
        await this.permissions.assertBusinessAccess(
          user,
          businessId,
          "financial:manage",
          tx,
        );
        const { where, timezone } = await this.period(tx, businessId, input);
        // Serialize import/link/correction for a tenant. Unique partial indexes also
        // enforce one active link per external reference and ledger row.
        await tx.$queryRawUnsafe(
          "SELECT pg_advisory_xact_lock(hashtext($1))::text",
          JSON.stringify(["external-tender-links", businessId]),
        );
        const previous = await tx.externalTenderLink.findUnique({
          where: {
            businessId_requestId: { businessId, requestId: input.requestId },
          },
        });
        if (previous) {
          if (
            previous.actorId !== user.id ||
            previous.ledgerEntryId !== input.ledgerEntryId ||
            previous.referenceHash !== referenceHash ||
            previous.amountMinor !== amount ||
            previous.day !== input.day ||
            previous.method !== input.method ||
            previous.type !== input.type ||
            previous.currency !== "TRY" ||
            previous.timezone !== timezone
          )
            throw new ConflictException("Statement request already used");
          return receipt(previous);
        }
        const ledger = await tx.effectiveLedgerEntry.findFirst({
          where: { ...where, id: input.ledgerEntryId },
        });
        if (!ledger)
          throw new NotFoundException("Scoped ledger entry not found");
        if (ledger.type !== input.type || BigInt(ledger.amountMinor) !== amount)
          throw new ConflictException(
            "Statement entry does not match ledger amount or type",
          );
        if (
          await tx.externalTenderLink.findFirst({
            where: {
              businessId,
              status: "ACTIVE",
              OR: [{ ledgerEntryId: input.ledgerEntryId }, { referenceHash }],
            },
          })
        )
          throw new ConflictException(
            "Ledger or statement reference already linked",
          );
        const r = await tx.externalTenderLink.create({
          data: {
            businessId,
            ledgerEntryId: input.ledgerEntryId,
            actorId: user.id,
            requestId: input.requestId,
            referenceHash,
            method: input.method,
            currency: "TRY",
            type: input.type,
            amountMinor: amount,
            day: input.day,
            timezone,
          },
        });
        await tx.auditLog.create({
          data: {
            businessId,
            actorId: user.id,
            actorType: "USER",
            action: "EXTERNAL_TENDER_MANUAL_LINK",
            resourceType: "ExternalTenderLink",
            resourceId: r.id,
            result: "SUCCEEDED",
            metadata: { ledgerEntryId: r.ledgerEntryId, provenance },
          },
        });
        return receipt(r);
      },
      { isolationLevel: Prisma.TransactionIsolationLevel.ReadCommitted },
    );
  }
  async revoke(user: AuthenticatedUser, businessId: string, linkId: string) {
    if (!id(linkId)) throw new BadRequestException("Invalid link ID");
    return this.db.$transaction(
      async (tx: PrismaService) => {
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
        await tx.$queryRawUnsafe(
          "SELECT pg_advisory_xact_lock(hashtext($1))::text",
          JSON.stringify(["external-tender-links", businessId]),
        );
        const r = await tx.externalTenderLink.findFirst({
          where: { businessId, id: linkId },
        });
        if (!r) throw new NotFoundException("Statement link not found");
        if (r.status === "REVOKED") return receipt(r);
        const changed = await tx.externalTenderLink.updateMany({
          where: { businessId, id: linkId, status: "ACTIVE" },
          data: {
            status: "REVOKED",
            revokedAt: new Date(),
            revokedById: user.id,
          },
        });
        if (changed.count !== 1)
          throw new ConflictException("Statement link changed");
        const revoked = await tx.externalTenderLink.findFirstOrThrow({
          where: { businessId, id: linkId },
        });
        await tx.auditLog.create({
          data: {
            businessId,
            actorId: user.id,
            actorType: "USER",
            action: "EXTERNAL_TENDER_MANUAL_UNLINK",
            resourceType: "ExternalTenderLink",
            resourceId: r.id,
            result: "SUCCEEDED",
            metadata: { ledgerEntryId: r.ledgerEntryId, provenance },
          },
        });
        return receipt(revoked);
      },
      { isolationLevel: Prisma.TransactionIsolationLevel.ReadCommitted },
    );
  }
}
