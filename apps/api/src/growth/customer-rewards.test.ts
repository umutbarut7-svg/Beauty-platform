import { it, expect, vi } from "vitest";
import type { PrismaService } from "../database/prisma.service.js";
import type { AuthenticatedUser } from "../auth/auth.types.js";
import { customerRewards } from "./customer-rewards.js";
const user = { role: "CUSTOMER", id: "owner" } as AuthenticatedUser;
function harness() {
  const grant = {
    id: "g",
    userId: user.id,
    businessId: "b",
    business: { name: "Salon" },
    sourceType: "GROWTH_REFERRAL",
    sourceId: "ref",
    amountMinor: 900n,
    createdAt: new Date("2024-01-01"),
    currency: "TRY",
    expiresAt: null,
    consumptions: [
      {
        id: "usage",
        grantId: "g",
        amountMinor: 100n,
        createdAt: new Date("2024-01-02"),
      },
    ],
  };
  const reward = {
    businessId: "b",
    creditGrantId: "g",
    referralId: "ref",
    beneficiaryType: "USER",
    beneficiaryId: user.id,
    type: "CREDIT",
    status: "GRANTED",
    currency: "TRY",
    amountMinor: 900n,
    expiresAt: null,
    reversedAt: null,
  };
  const tx = {
    financialCreditGrant: {
      findFirst: vi.fn(async () => null),
      findMany: vi.fn(async () => [grant]),
    },
    growthReward: { findMany: vi.fn(async () => [reward]) },
  };
  const db = {
    $transaction: (fn: (arg: typeof tx) => unknown) => fn(tx),
  } as unknown as PrismaService;
  return { tx, db, reward };
}
it("scopes history to the authenticated beneficiary and redacts credit internals", async () => {
  const { tx, db, reward } = harness();
  const history = await customerRewards(db, user);
  expect(tx.financialCreditGrant.findMany).toHaveBeenCalledWith(
    expect.objectContaining({
      where: { userId: "owner", sourceType: "GROWTH_REFERRAL" },
    }),
  );
  expect(history.items[0]).toMatchObject({
    creditStatus: "RECORDED",
    eligibleRemainderMinor: "800",
    spendingEnabled: false,
  });
  expect(JSON.stringify(history)).not.toMatch(
    /referralId|sourceId|userId|businessId|consumptions/,
  );
  reward.status = "REVERSED";
  expect((await customerRewards(db, user)).items[0]).toMatchObject({
    creditStatus: "REVOKED",
    eligibleRemainderMinor: "0",
  });
  reward.beneficiaryId = "foreign";
  expect((await customerRewards(db, user)).items[0]).toMatchObject({
    creditStatus: "REVIEW_REQUIRED",
    eligibleRemainderMinor: "0",
  });
});
it("rejects a foreign cursor and staff requests before listing credits", async () => {
  const { db, tx } = harness();
  await expect(customerRewards(db, user, "other")).rejects.toMatchObject({
    status: 404,
  });
  expect(tx.financialCreditGrant.findFirst).toHaveBeenCalledWith(
    expect.objectContaining({
      where: { id: "other", userId: "owner", sourceType: "GROWTH_REFERRAL" },
    }),
  );
  await expect(
    customerRewards(db, { ...user, role: "STAFF" }),
  ).rejects.toMatchObject({ status: 403 });
  expect(tx.financialCreditGrant.findMany).not.toHaveBeenCalled();
});
