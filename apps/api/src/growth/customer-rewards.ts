import {
  BadRequestException,
  ForbiddenException,
  NotFoundException,
} from "@nestjs/common";
import type { Prisma } from "@prisma/client";
import type { AuthenticatedUser } from "../auth/auth.types.js";
import type { PrismaService } from "../database/prisma.service.js";
import { describeCreditGrant } from "../monetization/grant-credit-balance.js";

export async function customerRewards(
  db: PrismaService,
  user: AuthenticatedUser,
  after?: string,
) {
  if (user.role !== "CUSTOMER" || !user.id) throw new ForbiddenException();
  if (
    after !== undefined &&
    (typeof after !== "string" || !/^[A-Za-z0-9_-]{1,64}$/.test(after))
  )
    throw new BadRequestException("Invalid reward cursor");
  return db.$transaction(
    async (tx: Prisma.TransactionClient) => {
      const scope = { userId: user.id, sourceType: "GROWTH_REFERRAL" };
      const cursor = after
        ? await tx.financialCreditGrant.findFirst({
            where: { ...scope, id: after },
            select: { id: true, createdAt: true },
          })
        : null;
      if (after && !cursor)
        throw new NotFoundException("Unknown reward cursor");
      const grants = await tx.financialCreditGrant.findMany({
        where: {
          ...scope,
          ...(cursor
            ? {
                OR: [
                  { createdAt: { lt: cursor.createdAt } },
                  { createdAt: cursor.createdAt, id: { lt: cursor.id } },
                ],
              }
            : {}),
        },
        orderBy: [{ createdAt: "desc" }, { id: "desc" }],
        take: 21,
        include: {
          business: { select: { name: true } },
          consumptions: {
            select: {
              id: true,
              grantId: true,
              amountMinor: true,
              createdAt: true,
            },
          },
        },
      });
      const page = grants.slice(0, 20);
      const rewards = page.length
        ? await tx.growthReward.findMany({
            where: {
              OR: page.map((g) => ({
                businessId: g.businessId,
                creditGrantId: g.id,
              })),
            },
          })
        : [];
      const asOf = new Date();
      const items = page.map((grant) => {
        const evidence = rewards.filter(
          (r) =>
            r.businessId === grant.businessId && r.creditGrantId === grant.id,
        );
        const state = describeCreditGrant(grant, evidence, asOf);
        return {
          id: grant.id,
          businessName: grant.business.name,
          currency: grant.currency,
          createdAt: grant.createdAt,
          expiresAt: grant.expiresAt,
          ...state,
        };
      });
      return { items, nextCursor: grants.length > 20 ? page[19]!.id : null };
    },
    { isolationLevel: "RepeatableRead" },
  );
}
