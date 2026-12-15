import { ForbiddenException, NotFoundException } from "@nestjs/common";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { PrismaService } from "../database/prisma.service.js";
import { NotificationsService } from "./notifications.service.js";

const customer = {
  id: "customer-account",
  email: "customer@example.test",
  role: "CUSTOMER",
} as const;
const date = new Date("2026-12-12T12:00:00.000Z");

function fixture() {
  const notification = {
    findFirst: vi.fn(),
    findMany: vi.fn(),
    count: vi.fn(),
    updateMany: vi.fn(),
  };
  const service = new NotificationsService(
    { notification } as unknown as PrismaService,
    {} as ConstructorParameters<typeof NotificationsService>[1],
    {} as ConstructorParameters<typeof NotificationsService>[2],
  );
  return { notification, service };
}

afterEach(() => vi.unstubAllEnvs());

describe("Customer notifications", () => {
  it("checks the cursor in the same recipient scope and uses stable keyset pagination", async () => {
    vi.stubEnv("ORZELL_APPOINTMENT_MESSAGING_ENABLED", "false");
    const { service, notification } = fixture();
    notification.findFirst.mockResolvedValue({
      id: "previous",
      createdAt: date,
    });
    notification.findMany.mockResolvedValue(
      Array.from({ length: 21 }, (_, index) => ({ id: String(index) })),
    );
    notification.count.mockResolvedValue(4);

    const page = await service.customerInbox(customer, "previous");
    expect(page.items).toHaveLength(20);
    expect(page).toMatchObject({ unreadCount: 4, nextCursor: "19" });
    const scope = notification.findFirst.mock.calls[0]?.[0].where;
    expect(scope).toMatchObject({
      id: "previous",
      userId: customer.id,
      archivedAt: null,
      channel: "IN_APP",
      status: { in: ["SENT", "DELIVERED"] },
    });
    expect(scope.AND[0].OR).toHaveLength(1);
    expect(scope.AND[0].OR[0]).toMatchObject({
      messageId: null,
      business: {
        customers: { some: { userCustomer: { userId: customer.id } } },
      },
    });
    const withoutId = { ...scope };
    delete withoutId.id;
    expect(notification.findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: {
          ...withoutId,
          OR: [
            { createdAt: { lt: date } },
            { createdAt: date, id: { lt: "previous" } },
          ],
        },
        orderBy: [{ createdAt: "desc" }, { id: "desc" }],
      }),
    );
    expect(notification.count).toHaveBeenCalledWith({
      where: { ...withoutId, readAt: null },
    });
  });

  it("includes message alerts only for an enabled conversation on the customer's appointment", async () => {
    vi.stubEnv("ORZELL_APPOINTMENT_MESSAGING_ENABLED", "true");
    const { service, notification } = fixture();
    notification.findMany.mockResolvedValue([]);
    await service.customerInbox(customer);
    const where = notification.findMany.mock.calls[0]?.[0].where;
    expect(where.AND[0].OR[1]).toMatchObject({
      userId: customer.id,
      appointment: { customer: { userId: customer.id } },
      message: {
        hiddenAt: null,
        sender: { accountDeletedAt: null },
        conversation: {
          participants: { some: { userId: customer.id, leftAt: null } },
        },
      },
    });
  });

  it("hides foreign IDs and keeps an already read notification unchanged", async () => {
    const { service, notification } = fixture();
    notification.findFirst.mockResolvedValue(null);
    await expect(
      service.customerInbox(customer, "unknown"),
    ).rejects.toBeInstanceOf(NotFoundException);
    expect(notification.findMany).not.toHaveBeenCalled();

    notification.updateMany.mockResolvedValue({ count: 0 });
    notification.count.mockResolvedValueOnce(0).mockResolvedValueOnce(1);
    await expect(
      service.readCustomerNotification(customer, "unknown"),
    ).rejects.toBeInstanceOf(NotFoundException);
    await expect(
      service.readCustomerNotification(customer, "already-read"),
    ).resolves.toEqual({ id: "already-read" });
    expect(notification.updateMany).toHaveBeenLastCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({
          userId: customer.id,
          id: "already-read",
          readAt: null,
        }),
      }),
    );
  });

  it("rejects business accounts before querying notifications", async () => {
    const { service, notification } = fixture();
    await expect(
      service.customerInbox({ ...customer, role: "BUSINESS_OWNER" }),
    ).rejects.toBeInstanceOf(ForbiddenException);
    expect(notification.findMany).not.toHaveBeenCalled();
  });
});
