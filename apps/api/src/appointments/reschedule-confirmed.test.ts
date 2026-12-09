/* eslint-disable @typescript-eslint/no-explicit-any */
import "reflect-metadata";
import { describe, it, expect, vi } from "vitest";
import { AppointmentsService } from "./appointments.service.js";
const user = {
  id: "owner",
  email: "owner@example.test",
  role: "BUSINESS_OWNER" as const,
};
const dto = {
  startsAt: "2099-01-02T10:00:00.000Z",
  endsAt: "2099-01-02T11:00:00.000Z",
  expectedStatus: "CONFIRMED" as const,
  expectedUpdatedAt: "2026-12-09T10:00:00.000Z",
  customerAgreed: true as const,
};
function fixture() {
  const row = {
    id: "a",
    businessId: "b",
    status: "CONFIRMED",
    staffId: "s",
    locationId: "l",
    serviceId: "v",
    ticket: null,
    startsAt: new Date("2099-01-01T10:00:00Z"),
    endsAt: new Date("2099-01-01T11:00:00Z"),
    updatedAt: new Date(dto.expectedUpdatedAt),
    price: "100",
    currency: "TRY",
  };
  const update = vi.fn(async ({ data }: any) => {
      Object.assign(row, data);
      return [row];
    }),
    audit = vi.fn(),
    count = vi.fn(async () => 0);
  const tx = {
    $queryRawUnsafe: vi.fn(),
    appointment: {
      findFirst: vi.fn(async ({ where }: any) =>
        where.businessId === "b" && where.id === "a" ? row : null,
      ),
      updateManyAndReturn: update,
    },
    notification: { count },
    business: {
      findUnique: vi.fn(async () => ({ timezone: "Europe/Istanbul" })),
    },
    auditLog: { create: audit },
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
  return { row, tx, update, audit, count, access, calculate, service };
}
describe("confirmed appointment time change", () => {
  it("uses existing availability and preserves price with atomic audit", async () => {
    const { service, update, audit, calculate, row } = fixture();
    await expect(
      service.rescheduleConfirmed(user, "b", "a", dto),
    ).resolves.toMatchObject({ startsAt: new Date(dto.startsAt) });
    expect(calculate).toHaveBeenCalledWith(
      expect.objectContaining({
        excludeAppointmentId: "a",
        staffMemberId: "s",
        serviceId: "v",
      }),
      expect.anything(),
    );
    expect(update.mock.calls[0]?.[0].data).not.toHaveProperty("price");
    expect(row.price).toBe("100");
    expect(audit).toHaveBeenCalledTimes(1);
    await expect(
      service.rescheduleConfirmed(user, "b", "a", dto),
    ).rejects.toThrow("changed");
  });
  it("denies foreign records, queued notifications and unavailable slots", async () => {
    const { service, count, calculate, update } = fixture();
    await expect(
      service.rescheduleConfirmed(user, "other", "a", dto),
    ).rejects.toThrow("not found");
    count.mockResolvedValueOnce(1);
    await expect(
      service.rescheduleConfirmed(user, "b", "a", dto),
    ).rejects.toThrow("notifications");
    calculate.mockResolvedValueOnce([]);
    await expect(
      service.rescheduleConfirmed(user, "b", "a", dto),
    ).rejects.toThrow("unavailable");
    expect(update).not.toHaveBeenCalled();
  });
});
