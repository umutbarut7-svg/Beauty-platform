import { randomUUID } from "node:crypto";
import {
  ConflictException,
  ForbiddenException,
  Inject,
  Injectable,
  NotFoundException,
  UnauthorizedException,
} from "@nestjs/common";
import { Prisma } from "@prisma/client";
import { compare, hash } from "bcryptjs";
import { PRISMA_SERVICE } from "../database/database.tokens.js";
import type { PrismaService } from "../database/prisma.service.js";
import type { AuthenticatedUser } from "./auth.types.js";

const receipt = {
  id: true,
  requestedAt: true,
  completedAt: true,
} satisfies Prisma.AccountDeletionRequestSelect;

@Injectable()
export class AccountDeletionService {
  constructor(@Inject(PRISMA_SERVICE) private readonly db: PrismaService) {}

  current(user: AuthenticatedUser) {
    return this.db.accountDeletionRequest.findUnique({
      where: { userId: user.id },
      select: receipt,
    });
  }

  async request(user: AuthenticatedUser, password: string) {
    const account = await this.db.user.findUnique({
      where: { id: user.id },
      select: { passwordHash: true, accountDeletedAt: true },
    });
    if (
      account?.accountDeletedAt ||
      !account ||
      !(await compare(password, account.passwordHash))
    )
      throw new ForbiddenException("Hesap parolası doğrulanamadı.");

    return this.db.$transaction(async (tx: Prisma.TransactionClient) => {
      const locked = await this.lockAccount(tx, user.id);
      if (
        !locked ||
        locked.accountDeletedAt ||
        locked.passwordHash !== account.passwordHash
      )
        throw new ForbiddenException("Hesap parolası doğrulanamadı.");

      await this.lockPhotos(tx, user.id);
      const request = await tx.accountDeletionRequest.upsert({
        where: { userId: user.id },
        create: { userId: user.id },
        update: {},
        select: receipt,
      });
      await tx.mvpPhotoConsent.updateMany({
        where: { ownerId: user.id, revokedAt: null },
        data: { revokedAt: request.requestedAt },
      });
      await tx.mvpPhoto.updateMany({
        where: { ownerId: user.id, deletedAt: null, revokedAt: null },
        data: { revokedAt: request.requestedAt },
      });
      await tx.mvpPhotoAnalysis.updateMany({
        where: { ownerId: user.id },
        data: {
          status: "REVOKED",
          intent: "",
          target: "",
          answers: [],
          output: Prisma.DbNull,
          matchingStatus: null,
          matchingRequestId: null,
          matchingOutput: Prisma.DbNull,
        },
      });
      return request;
    });
  }

  async pending(user: AuthenticatedUser, cursor?: string) {
    await this.requireOperator(this.db, user.id);
    const items = await this.db.accountDeletionRequest.findMany({
      where: { completedAt: null, ...(cursor ? { id: { gt: cursor } } : {}) },
      orderBy: { id: "asc" },
      take: 51,
      select: { ...receipt, userId: true },
    });
    return {
      items: items.slice(0, 50),
      nextCursor: items.length > 50 ? items[49]!.id : null,
    };
  }

  async complete(
    actor: AuthenticatedUser,
    requestId: string,
    evidenceRef: string,
  ) {
    await this.requireOperator(this.db, actor.id);
    const unusablePassword = await hash(randomUUID(), 12);

    return this.db.$transaction(async (tx: Prisma.TransactionClient) => {
      await this.requireOperator(tx, actor.id);
      const request = await tx.accountDeletionRequest.findUnique({
        where: { id: requestId },
      });
      if (!request)
        throw new NotFoundException("Account deletion request not found");
      if (request.userId === actor.id)
        throw new ForbiddenException("Self-approval is not permitted");

      const account = await this.lockAccount(tx, request.userId);
      const latest = await tx.accountDeletionRequest.findUniqueOrThrow({
        where: { id: requestId },
      });
      if (latest.completedAt) {
        if (
          latest.completedBy !== actor.id ||
          latest.evidenceRef !== evidenceRef
        )
          throw new ConflictException("Account deletion is already recorded");
        return { id: latest.id, completedAt: latest.completedAt };
      }
      if (!account || account.accountDeletedAt)
        throw new ConflictException(
          "Account deletion state requires reconciliation",
        );

      await this.lockPhotos(tx, request.userId);
      const userId = request.userId;
      const [memberships, staff, pendingPhotos, openAppointments] =
        await Promise.all([
          tx.businessMember.count({ where: { userId } }),
          tx.staff.count({ where: { userId } }),
          tx.mvpPhoto.count({ where: { ownerId: userId, deletedAt: null } }),
          tx.appointment.count({
            where: {
              status: {
                in: ["PENDING", "CONFIRMED", "CHECKED_IN", "IN_PROGRESS"],
              },
              OR: [
                { customer: { userId } },
                { businessCustomer: { userCustomer: { userId } } },
              ],
            },
          }),
        ]);
      if (memberships || staff)
        throw new ConflictException(
          "Tenant ownership and staff access must be transferred or detached first",
        );
      if (pendingPhotos)
        throw new ConflictException("Photo erasure has not yet been confirmed");

      if (openAppointments)
        throw new ConflictException(
          "Open appointments must be resolved before account erasure",
        );

      const completedAt = new Date();
      await tx.user.update({
        where: { id: userId },
        data: {
          email: `deleted-${randomUUID()}@account-deleted.invalid`,
          passwordHash: unusablePassword,
          accountDeletedAt: completedAt,
          preferredLanguage: null,
          preferredLocale: null,
          preferredCurrency: null,
          preferredTimezone: null,
        },
      });
      await tx.refreshSession.deleteMany({ where: { userId } });
      await tx.pushDevice.deleteMany({ where: { userId } });
      await tx.notificationPreference.deleteMany({ where: { userId } });
      await tx.launchInterest.deleteMany({ where: { ownerId: userId } });
      await tx.customerResultDemand.deleteMany({ where: { ownerId: userId } });
      await tx.mvpPhotoAnalysis.deleteMany({ where: { ownerId: userId } });
      await tx.mvpPhoto.deleteMany({
        where: { ownerId: userId, deletedAt: { not: null } },
      });
      await tx.customer.updateMany({
        where: { userId },
        data: {
          preferredLanguage: null,
          preferredLocale: null,
          preferredCurrency: null,
          preferredTimezone: null,
          measurementSystem: null,
        },
      });
      return tx.accountDeletionRequest.update({
        where: { id: requestId },
        data: { completedAt, completedBy: actor.id, evidenceRef },
        select: { id: true, completedAt: true },
      });
    });
  }

  private async requireOperator(
    db: Pick<Prisma.TransactionClient, "user">,
    id: string,
  ) {
    const operator = await db.user.findUnique({
      where: { id },
      select: { role: true, accountDeletedAt: true },
    });
    if (!operator || operator.accountDeletedAt)
      throw new UnauthorizedException("Account is unavailable");
    if (operator.role !== "SUPER_ADMIN")
      throw new ForbiddenException(
        "Platform privacy operator access is required",
      );
  }

  private async lockAccount(tx: Prisma.TransactionClient, id: string) {
    const rows = await tx.$queryRaw<
      Array<{ passwordHash: string; accountDeletedAt: Date | null }>
    >`
      SELECT "passwordHash", "accountDeletedAt" FROM "User" WHERE "id" = ${id} FOR UPDATE
    `;
    return rows[0];
  }

  private lockPhotos(tx: Prisma.TransactionClient, userId: string) {
    return tx.$queryRaw`SELECT pg_advisory_xact_lock(hashtext(${`mvp-photo:${userId}`}))::text`;
  }
}
