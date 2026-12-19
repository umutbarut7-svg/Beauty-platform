import { expect, it, vi } from "vitest";
import { SalonImportController } from "./salon-import.controller.js";
const owner = {
  id: "actor",
  role: "BUSINESS_OWNER",
  email: "user@example.test",
} as const;
const dto = {
  sheet: "Personel",
  input: "Test\tKişi\tİsim\tMerkez\tHAYIR",
} as const;
function fixture() {
  const staff: {
    id: string;
    firstName: string;
    lastName: string;
    displayName: string;
    acceptsBookings: boolean;
    isActive: boolean;
    locations: { locationId: string }[];
  }[] = [];
  const tx = {
    $queryRaw: vi.fn(),
    business: {
      findUnique: async () => ({ currency: "TRY", status: "ACTIVE" }),
    },
    staff: {
      findMany: async () => staff,
      create: vi.fn(async ({ data }) => {
        const person = {
          ...data,
          id: "s",
          isActive: true,
          locations: [{ locationId: "l" }],
        };
        staff.push(person);
        return person;
      }),
    },
    location: {
      findMany: async () => [{ name: "Merkez", id: "l", isActive: true }],
    },
    staffLocation: { create: vi.fn() },
    auditLog: { create: vi.fn(), findMany: vi.fn().mockResolvedValue([]) },
  };
  const db = {
    $transaction: (fn: (client: typeof tx) => Promise<unknown>) => fn(tx),
  };
  const access = { assertBusinessAccess: vi.fn() };
  return {
    controller: new SalonImportController(db as never, access as never),
    tx,
    access,
  };
}
it("binds confirmation to input, actor and tenant then suppresses a repeated staff creation", async () => {
  const { controller, tx } = fixture();
  const { digest } = await controller.preview(owner, "b", dto);
  expect(digest).toHaveLength(64);
  expect(tx.staff.create).not.toHaveBeenCalled();
  const command = { ...dto, digest };
  await expect(
    controller.confirm(owner, "other", command),
  ).rejects.toMatchObject({ status: 409 });
  await expect(
    controller.confirm({ ...owner, id: "other" }, "b", command),
  ).rejects.toMatchObject({ status: 409 });
  await expect(
    controller.confirm(owner, "b", {
      ...command,
      input: dto.input.replace("HAYIR", "EVET"),
    }),
  ).rejects.toMatchObject({ status: 409 });
  await expect(controller.confirm(owner, "b", command)).resolves.toMatchObject({
    count: 1,
  });
  await expect(controller.confirm(owner, "b", command)).rejects.toMatchObject({
    status: 409,
  });
  expect(tx.staff.create).toHaveBeenCalledTimes(1);
  expect(tx.staffLocation.create).toHaveBeenCalledWith({
    data: { businessId: "b", staffId: "s", locationId: "l" },
  });
  expect(tx.auditLog.create).toHaveBeenCalledTimes(1);
  expect(JSON.stringify(tx.auditLog.create.mock.calls)).not.toContain("Kişi");
});
it("requires business permissions before reading import targets", async () => {
  const { controller, access, tx } = fixture();
  access.assertBusinessAccess.mockRejectedValueOnce(new Error("denied"));
  await expect(controller.preview(owner, "b", dto)).rejects.toThrow("denied");
  expect(tx.staff.create).not.toHaveBeenCalled();
});

it("recovers only a matching committed receipt without repeating an import", async () => {
  const { controller, tx, access } = fixture();
  const { digest } = await controller.preview(owner, "b", dto);
  const query = { sheet: dto.sheet, digest: digest! };
  await expect(
    controller.confirm(owner, "b", { ...dto, digest }),
  ).resolves.toMatchObject({ count: 1 });
  expect(tx.auditLog.create).toHaveBeenCalledWith({
    data: expect.objectContaining({
      correlationId: "salon-setup:" + digest,
      metadata: { sheet: dto.sheet, count: 1, reviewed: 1 },
    }),
  });
  tx.auditLog.findMany.mockResolvedValueOnce([
    { metadata: { sheet: dto.sheet, count: 1 } },
  ]);
  await expect(controller.receipt(owner, "b", query)).resolves.toEqual({
    businessId: "b",
    digest,
    sheet: dto.sheet,
    state: "CONFIRMED",
    count: 1,
  });
  expect(tx.auditLog.findMany).toHaveBeenCalledWith({
    where: {
      businessId: "b",
      actorId: owner.id,
      actorType: "USER",
      action: "salon.setup_import",
      resourceType: "Business",
      resourceId: "b",
      result: "SUCCEEDED",
      correlationId: "salon-setup:" + digest,
    },
    select: { metadata: true },
    take: 2,
  });
  await expect(
    controller.receipt({ ...owner, id: "other" }, "other", query),
  ).resolves.toMatchObject({ state: "UNVERIFIED" });
  expect(tx.auditLog.findMany).toHaveBeenLastCalledWith(
    expect.objectContaining({
      where: expect.objectContaining({ businessId: "other", actorId: "other" }),
    }),
  );
  expect(tx.staff.create).toHaveBeenCalledTimes(1);
  expect(tx.auditLog.create).toHaveBeenCalledTimes(1);
  expect(access.assertBusinessAccess).toHaveBeenCalledWith(
    owner,
    "b",
    "staff:create",
    tx,
  );
});

it("does not infer failure from absent, inconsistent or duplicate receipts", async () => {
  const { controller, tx } = fixture();
  const query = { sheet: dto.sheet, digest: "a".repeat(64) };
  const row = { metadata: { sheet: dto.sheet, count: 1 } };
  for (const matching of [
    [],
    [{ metadata: { sheet: "Hizmetler", count: 1 } }],
    [{ metadata: { sheet: dto.sheet, count: -1 } }],
    [row, row],
  ]) {
    tx.auditLog.findMany.mockResolvedValueOnce(matching);
    await expect(controller.receipt(owner, "b", query)).resolves.toMatchObject({
      state: "UNVERIFIED",
    });
  }
  expect(tx.staff.create).not.toHaveBeenCalled();
  expect(tx.auditLog.create).not.toHaveBeenCalled();
});

it("rejects denied, staff and invalid receipt requests before reading the audit log", async () => {
  const { controller, tx, access } = fixture();
  const query = { sheet: dto.sheet, digest: "a".repeat(64) };
  access.assertBusinessAccess.mockRejectedValueOnce(new Error("denied"));
  await expect(controller.receipt(owner, "b", query)).rejects.toThrow("denied");
  await expect(
    controller.receipt({ ...owner, role: "STAFF" }, "b", query),
  ).rejects.toMatchObject({ status: 403 });
  await expect(
    controller.receipt(owner, "b", { ...query, digest: "wrong" }),
  ).rejects.toMatchObject({ status: 400 });
  expect(tx.auditLog.findMany).not.toHaveBeenCalled();
});
