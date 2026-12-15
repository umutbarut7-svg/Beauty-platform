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
    auditLog: { create: vi.fn() },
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
