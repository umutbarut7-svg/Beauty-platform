import { describe, expect, it, vi } from "vitest";
import {
  readServiceContribution,
  moreServiceContribution,
  type ContributionDays,
} from "./business-inventory.js";
import type { MvpApiClient } from "./mvp-client.js";

const until = "2026-12-17T12:00:00.000Z";
const stamp = Date.parse(until);
const path = "/businesses/salon/products/service-contribution";
const page = (days: ContributionDays) => ({
  businessId: "salon",
  days,
  since: new Date(stamp - days * 86400000).toISOString(),
  until,
  items: [],
  hasMore: false,
  nextCursor: null,
});
const row = (n: number) => ({
  serviceId: `service-${String(n).padStart(3, "0")}`,
  serviceName: "Test",
  currency: "TRY",
  minorUnit: 2,
  completed: "1",
  grossMinor: "10000",
  discountMinor: "0",
  collectedMinor: "10000",
  refundedMinor: "0",
  materialMinor: "900",
  commissionMinor: "2000",
  contributionMinor: "7100",
  missingCollection: "0",
  missingMaterials: "0",
  missingCommission: "0",
});
const mockApi = (response: unknown) => {
  const request = vi.fn().mockResolvedValue(response);
  return { request, api: { request } as Pick<MvpApiClient, "request"> };
};

describe("service contribution periods", () => {
  it.each([1, 7, 30] as const)(
    "validates the %i-day period and query",
    async (days) => {
      const { api, request } = mockApi(page(days));
      expect(
        await readServiceContribution(api, "salon", undefined, days),
      ).toMatchObject({ days, until });
      expect(request).toHaveBeenCalledWith(
        path + (days === 30 ? "" : "?days=" + days),
      );
    },
  );
  it("retains the legacy 30-day response/cursor contract", async () => {
    const legacy = { ...page(30), days: undefined };
    const { api } = mockApi(legacy);
    expect((await readServiceContribution(api, "salon")).days).toBe(30);
  });
  it("rejects a response with swapped period or span", async () => {
    const { api } = mockApi(page(7));
    await expect(
      readServiceContribution(api, "salon", undefined, 1),
    ).rejects.toThrow();
    const swapped = mockApi({ ...page(1), days: 7 });
    await expect(
      readServiceContribution(swapped.api, "salon", undefined, 1),
    ).rejects.toThrow();
  });
  it("binds a weekly cursor to the same period and anchored cutoff", async () => {
    const cursor = ["salon", stamp, "service-099", "TRY", 7].join(".");
    const first = mockApi({
      ...page(7),
      items: Array.from({ length: 100 }, (_, i) => row(i)),
      hasMore: true,
      nextCursor: cursor,
    });
    const report = await readServiceContribution(
      first.api,
      "salon",
      undefined,
      7,
    );
    expect(report.nextCursor).toBe(cursor);
    const next = mockApi({ ...page(7), items: [row(100)] });
    const merged = await moreServiceContribution(next.api, "salon", report);
    expect(merged.items).toHaveLength(101);
    expect(merged.days).toBe(7);
    expect(next.request).toHaveBeenCalledWith(path + "?days=7&after=" + cursor);
    await expect(
      readServiceContribution(next.api, "salon", cursor, 1),
    ).rejects.toThrow();
    const wrongCursor = mockApi({
      ...page(7),
      items: Array.from({ length: 100 }, (_, i) => row(i)),
      hasMore: true,
      nextCursor: cursor.replace(/\.7$/, ""),
    });
    await expect(
      readServiceContribution(wrongCursor.api, "salon", undefined, 7),
    ).rejects.toThrow();
  });
});
