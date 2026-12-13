import "reflect-metadata";
import { describe, it, expect, vi } from "vitest";
import { CustomersService } from "./customers.service.js";
const user = {
  id: "owner",
  email: "owner@example.test",
  role: "BUSINESS_OWNER" as const,
};
const expectedUpdatedAt = "2026-12-09T10:00:00.000Z";
const dto = {
  phone: "+90 555 111 22 33",
  email: "NEW@EXAMPLE.TEST",
  alternateEmail: null,
  expectedUpdatedAt,
};
function fixture() {
  const row = {
    id: "c",
    businessId: "a",
    phone: "+905550000000",
    email: "old@example.test",
    alternateEmail: "alt@example.test",
    marketingConsent: false,
    smsConsent: false,
    emailConsent: false,
    userCustomerId: "linked",
    archivedAt: null,
    mergedIntoId: null,
    updatedAt: new Date(expectedUpdatedAt),
  };
  const tx = {
    businessCustomer: {
      findFirst: vi.fn(
        async ({
          where,
        }: {
          where: { id: string; businessId: string; updatedAt: Date };
        }) =>
          where.id === row.id &&
          where.businessId === row.businessId &&
          where.updatedAt.getTime() === row.updatedAt.getTime()
            ? row
            : null,
      ),
      updateManyAndReturn: vi.fn(
        async ({
          where,
          data,
        }: {
          where: { businessId: string; updatedAt: Date };
          data: Partial<typeof row>;
        }) => {
          if (
            where.businessId !== row.businessId ||
            where.updatedAt.getTime() !== row.updatedAt.getTime() ||
            row.marketingConsent ||
            row.smsConsent ||
            row.emailConsent
          )
            return [];
          Object.assign(row, data);
          return [row];
        },
      ),
    },
  };
  const access = vi.fn(),
    service = new CustomersService(
      {
        $transaction: async <T>(fn: (value: typeof tx) => Promise<T>) => fn(tx),
      } as never,
      { assertBusinessAccess: access } as never,
    );
  return { row, tx, service, access };
}
describe("tenant CRM contact edit", () => {
  it("normalizes, scopes and rejects stale revision without changing account or consent", async () => {
    const { row, tx, service, access } = fixture();
    await expect(service.reviseContact(user, "b", "c", dto)).rejects.toThrow(
      "changed",
    );
    await expect(
      service.reviseContact(user, "a", "c", dto),
    ).resolves.toMatchObject({
      email: "new@example.test",
      phone: "+905551112233",
      alternateEmail: null,
    });
    expect(row.userCustomerId).toBe("linked");
    expect(row.emailConsent).toBe(false);
    await expect(service.reviseContact(user, "a", "c", dto)).rejects.toThrow(
      "changed",
    );
    expect(tx.businessCustomer.updateManyAndReturn).toHaveBeenCalledTimes(1);
    expect(access).toHaveBeenCalledWith(user, "a", "customer:manage", tx);
  });
  it("blocks destination changes under active consent", async () => {
    const { row, tx, service } = fixture();
    row.emailConsent = true;
    await expect(service.reviseContact(user, "a", "c", dto)).rejects.toThrow(
      "consent",
    );
    expect(tx.businessCustomer.updateManyAndReturn).not.toHaveBeenCalled();
  });
});
