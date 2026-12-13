import "reflect-metadata";
import { describe, it, expect, vi } from "vitest";
import { CustomersService } from "./customers.service.js";
const user = {
  id: "owner",
  email: "owner@example.test",
  role: "BUSINESS_OWNER" as const,
};
const key = "12345678-1234-4123-8123-123456789abc";
describe("durable CRM creation", () => {
  it("replays only exact actor, scope and request; never recreates a note", async () => {
    const receipts = new Map<
      string,
      {
        businessId: string;
        key: string;
        actorId: string;
        operation: string;
        requestHash: string;
        resultId: string;
      }
    >();
    const note = vi.fn(async () => ({ id: "n" }));
    const tx = {
      crmCreateReceipt: {
        findUnique: vi.fn(
          async ({
            where,
          }: {
            where: { businessId_key: { businessId: string; key: string } };
          }) => receipts.get(JSON.stringify(where.businessId_key)),
        ),
        create: vi.fn(
          async ({
            data,
          }: {
            data: {
              businessId: string;
              key: string;
              actorId: string;
              operation: string;
              requestHash: string;
              resultId: string;
            };
          }) => {
            receipts.set(
              JSON.stringify({ businessId: data.businessId, key: data.key }),
              data,
            );
          },
        ),
      },
      businessCustomer: {
        findFirst: vi.fn(
          async ({ where }: { where: { businessId: string; id: string } }) =>
            where.businessId === "a" && where.id === "c" ? { id: "c" } : null,
        ),
      },
      customerNote: { create: note },
    };
    const access = vi.fn();
    const service = new CustomersService(
      {
        $transaction: async <T>(fn: (value: typeof tx) => Promise<T>) => fn(tx),
      } as never,
      { assertBusinessAccess: access } as never,
    );
    const dto = { requestId: key, content: "Note" };
    const result = await service.addConfirmedNote(user, "a", "c", dto);
    expect(result).toEqual({
      businessId: "a",
      requestId: key,
      operation: "NOTE",
      resultId: "n",
    });
    await expect(
      service.addConfirmedNote(user, "a", "c", dto),
    ).resolves.toEqual(result);
    await expect(
      service.addConfirmedNote(user, "a", "c", { ...dto, content: "Other" }),
    ).rejects.toThrow("different input");
    await expect(
      service.addConfirmedNote({ ...user, id: "other" }, "a", "c", dto),
    ).rejects.toThrow("different input");
    await expect(service.addConfirmedNote(user, "b", "c", dto)).rejects.toThrow(
      "Active customer",
    );
    expect(note).toHaveBeenCalledTimes(1);
    expect(access).toHaveBeenCalledWith(user, "a", "customer:manage", tx);
  });
});
