/* eslint-disable @typescript-eslint/no-explicit-any */
import "reflect-metadata";
import { describe, it, expect, vi } from "vitest";
import { Prisma } from "@prisma/client";
import { AppointmentsService } from "./appointments.service.js";
const user = {
  id: "owner",
  email: "owner@example.test",
  role: "BUSINESS_OWNER" as const,
};
const dto = {
  businessCustomerId: "c",
  staffMemberId: "s",
  locationId: "l",
  serviceId: "v",
  requestId: "12345678-1234-4123-8123-123456789abc",
  startsAt: "2099-01-01T10:00:00.000Z",
  endsAt: "2099-01-01T11:00:00.000Z",
  price: "100.00",
  currency: "TRY",
  customerAgreed: true as const,
};
function fixture(offline = false) {
  const receipts = new Map<string, any>(),
    rows = new Map<string, any>();
  const create = vi.fn(async ({ data }: any) => {
    const row = { id: "a", ...data };
    rows.set("a", row);
    return row;
  });
  const tx = {
    $queryRawUnsafe: vi.fn(),
    businessMember: {
      findUnique: vi.fn(async () => ({ id: "m", role: "BUSINESS_OWNER" })),
    },
    customer: {
      findUnique: vi.fn(async ({ where }: any) =>
        where.id === "linked" ? { id: "linked" } : null,
      ),
    },
    businessCustomer: {
      findFirst: vi.fn(async ({ where }: any) =>
        where.businessId === "b" && where.id === "c"
          ? { id: "c", userCustomerId: offline ? null : "linked" }
          : null,
      ),
    },
    business: {
      findUnique: vi.fn(async () => ({ timezone: "Europe/Istanbul" })),
    },
    staff: { findFirst: vi.fn(async () => ({ id: "s", userId: null })) },
    staffProfileService: {
      findFirst: vi.fn(async () => ({
        customPrice: null,
        service: { price: new Prisma.Decimal("100"), currency: "TRY" },
      })),
    },
    appointment: {
      create,
      findFirst: vi.fn(async ({ where }: any) => {
        const r = rows.get(where.id);
        return r &&
          r.businessId === where.businessId &&
          r.businessCustomerId === where.businessCustomerId
          ? r
          : null;
      }),
    },
    appointmentStatusHistory: { create: vi.fn() },
    auditLog: { create: vi.fn() },
    crmCreateReceipt: {
      findUnique: vi.fn(async ({ where }: any) =>
        receipts.get(where.businessId_key.key),
      ),
      create: vi.fn(async ({ data }: any) => {
        receipts.set(data.key, data);
        return data;
      }),
    },
  };
  const access = vi.fn(),
    calculate = vi.fn(async () => [
      { staffId: "s", startsAt: dto.startsAt, endsAt: dto.endsAt },
    ]);
  const service = new AppointmentsService(
    { ...tx, $transaction: async (fn: any) => fn(tx) } as never,
    { assertBusinessAccess: access } as never,
    { calculate } as never,
  );
  return { service, tx, create, calculate, access };
}
describe("manager appointment creation", () => {
  it("creates for the existing linked CRM profile and replays exactly once", async () => {
    const { service, tx, create, calculate } = fixture();
    const result = await service.managerCreate(user, "b", dto);
    expect(result).toEqual({
      businessId: "b",
      businessCustomerId: "c",
      requestId: dto.requestId,
      id: "a",
    });
    await expect(service.managerCreate(user, "b", dto)).resolves.toEqual(
      result,
    );
    expect(create).toHaveBeenCalledTimes(1);
    expect(calculate).toHaveBeenCalledTimes(1);
    expect(create.mock.calls[0]?.[0].data).toMatchObject({
      businessId: "b",
      customerId: "linked",
      businessCustomerId: "c",
      status: "PENDING",
    });
    expect(tx.auditLog.create).toHaveBeenCalledTimes(1);
    await expect(
      service.managerCreate(user, "b", { ...dto, price: "101" }),
    ).rejects.toThrow("different input");
  });
  it("denies missing linked customer and changed price before creation", async () => {
    const { service, create } = fixture();
    await expect(service.managerCreate(user, "other", dto)).rejects.toThrow(
      "Linked active customer",
    );
    await expect(
      service.managerCreate(user, "b", { ...dto, price: "101" }),
    ).rejects.toThrow("price or duration");
    expect(create).not.toHaveBeenCalled();
  });
});

it("creates accountless appointments only for explicitly selected pilot and exact CRM identity", async () => {
  vi.stubEnv("ORZELL_OFFLINE_CRM_BOOKING_BUSINESS_ID", "b");
  try {
    const { service, tx, create, calculate } = fixture(true);
    const offlineDto = { ...dto, accountKind: "CRM_ONLY" as const };
    await expect(service.managerCreate(user, "b", dto)).rejects.toThrow(
      "linkage changed",
    );
    const receipt = await service.managerCreate(user, "b", offlineDto);
    await expect(service.managerCreate(user, "b", offlineDto)).resolves.toEqual(
      receipt,
    );
    expect(create).toHaveBeenCalledTimes(1);
    expect(calculate).toHaveBeenCalledTimes(1);
    expect(create.mock.calls[0]?.[0].data).toMatchObject({
      customerId: null,
      businessCustomerId: "c",
      businessId: "b",
    });
    expect(tx.customer.findUnique).not.toHaveBeenCalledWith({
      where: { id: null },
      select: { id: true },
    });
    vi.stubEnv("ORZELL_OFFLINE_CRM_BOOKING_BUSINESS_ID", "");
    await expect(service.managerCreate(user, "b", offlineDto)).rejects.toThrow(
      "Linked active customer",
    );
  } finally {
    vi.unstubAllEnvs();
  }
});
