import { expect, it, vi } from "vitest";
import {
  readCustomerRewards,
  readVisibleNotifications,
} from "./customer-notifications.js";
import type { MvpApiClient } from "./mvp-client.js";
it("rejects unverified credit value or redemption in a history response", async () => {
  const credit = {
    id: "g",
    createdAt: "2026-01-01",
    businessName: "Salon",
    creditStatus: "REVOKED",
    expiresAt: null,
    currency: "TRY",
    eligibleRemainderMinor: "0",
    spendingEnabled: false,
  };
  const api = {
    request: vi.fn().mockResolvedValue({ items: [credit], nextCursor: null }),
  };
  expect((await readCustomerRewards(api)).items).toHaveLength(1);
  credit.eligibleRemainderMinor = "1";
  await expect(readCustomerRewards(api)).rejects.toThrow();
  credit.eligibleRemainderMinor = "0";
  credit.spendingEnabled = true;
  await expect(readCustomerRewards(api)).rejects.toThrow();
});
it("marks only the first twenty loaded unread items", async () => {
  const request = vi
    .fn()
    .mockResolvedValue({ items: [], nextCursor: null, unreadCount: 1 });
  await readVisibleNotifications({ request } as unknown as MvpApiClient, {
    items: Array.from({ length: 22 }, (_, i) => ({
      id: String(i),
      subject: null,
      body: "",
      business: { name: "Salon" },
      createdAt: "2026-01-01",
      readAt: i === 0 ? "2026-01-02" : null,
    })),
    unreadCount: 21,
    nextCursor: null,
  });
  expect(request).toHaveBeenCalledWith(
    "/mvp/v1/customer/notifications/read-visible",
    "POST",
    { ids: Array.from({ length: 20 }, (_, i) => String(i + 1)) },
  );
});
