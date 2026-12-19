import { expect, it, vi } from "vitest";
import { NotificationsService } from "./notifications.service.js";
it("limits batch reads to the authenticated customer's visible unread notifications", async () => {
  const notification = {
    updateMany: vi.fn(async () => ({ count: 1 })),
    findMany: vi.fn(async () => []),
    count: vi.fn(async () => 0),
  };
  const service = new NotificationsService(
    { notification } as never,
    {} as never,
    {} as never,
  );
  const user = {
    role: "CUSTOMER" as const,
    id: "self",
    email: "me@example.test",
  };
  await expect(
    service.readVisibleCustomerNotifications({ ...user, role: "STAFF" }, ["x"]),
  ).rejects.toMatchObject({ status: 403 });
  for (const ids of [
    [],
    ["x", "x"],
    ["../bad"],
    Array.from({ length: 21 }, (_, i) => String(i)),
  ])
    await expect(
      service.readVisibleCustomerNotifications(user, ids),
    ).rejects.toMatchObject({ status: 400 });
  expect(notification.updateMany).not.toHaveBeenCalled();
  await expect(
    service.readVisibleCustomerNotifications(user, ["mine", "other"]),
  ).resolves.toEqual({ items: [], unreadCount: 0, nextCursor: null });
  expect(notification.updateMany).toHaveBeenCalledWith({
    where: expect.objectContaining({
      userId: "self",
      id: { in: ["mine", "other"] },
      channel: "IN_APP",
      readAt: null,
      archivedAt: null,
      AND: expect.any(Array),
    }),
    data: { readAt: expect.any(Date) },
  });
});
