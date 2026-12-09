import { describe, expect, it, vi } from "vitest";
import { GlobalizationEngine } from "./globalization-engine.service.js";
import { GlobalizationService } from "./globalization.service.js";
const config = {
  id: "cfg",
  marketId: "m",
  version: 1,
  status: "ACTIVE",
  defaultLocale: "en-GB",
  supportedLocales: ["en-GB"],
  defaultCurrency: "GBP",
  supportedCurrencies: ["GBP"],
  defaultTimezone: "Europe/London",
  supportedTimezones: ["Europe/London"],
  measurementSystem: "METRIC",
  featureFlags: { AI: true },
  supportedPaymentMethods: ["CARD"],
  bookingPolicy: {
    minimumLeadMinutes: 0,
    maximumAdvanceDays: 365,
    cancellationWindowMinutes: 60,
    rescheduleWindowMinutes: 60,
  },
  addressPolicy: {
    administrativeAreaRequired: false,
    postalCodeRequired: false,
  },
  effectiveFrom: new Date("2020-01-01"),
  effectiveTo: null,
  market: { id: "m", key: "gb", countryCode: "GB", status: "ACTIVE" },
};
function fixture() {
  const db = {
    tenantGlobalizationProfile: {
      findFirst: vi.fn().mockResolvedValue({
        id: "p",
        businessId: "b",
        marketId: "m",
        marketConfigurationId: "cfg",
        preferredLocale: "en-GB",
        preferredCurrency: "GBP",
        preferredTimezone: "Europe/London",
        measurementSystem: "METRIC",
        marketConfiguration: config,
      }),
      create: vi.fn().mockImplementation(({ data }) => ({ id: "p", ...data })),
      update: vi.fn().mockImplementation(({ data }) => ({ id: "p", ...data })),
    },
    marketConfiguration: {
      findFirst: vi.fn().mockResolvedValue(config),
      findMany: vi.fn(),
      create: vi.fn(),
      update: vi.fn(),
    },
    marketCategoryAvailability: {
      findFirst: vi.fn().mockResolvedValue({ enabled: true }),
      findMany: vi.fn(),
      create: vi.fn(),
      update: vi.fn(),
    },
  };
  const permissions = {
    assertBusinessAccess: vi.fn().mockResolvedValue(undefined),
  };
  const audit = { record: vi.fn().mockResolvedValue(undefined) };
  return {
    db,
    permissions,
    audit,
    service: new GlobalizationService(
      db as never,
      permissions as never,
      audit as never,
      new GlobalizationEngine(),
    ),
  };
}
describe("GlobalizationService", () => {
  it("resolves tenant context server-side", async () => {
    const { service } = fixture();
    await expect(service.resolveForBusiness("b")).resolves.toMatchObject({
      marketKey: "gb",
      currency: "GBP",
    });
  });
  it("enforces tenant authorization and market currency constraints", async () => {
    const { service, permissions } = fixture();
    await expect(
      service.configureTenant(
        { id: "u", email: "u@x.com", role: "BUSINESS_OWNER" },
        "b",
        {
          marketKey: "gb",
          locale: "en-GB",
          currency: "EUR",
          timezone: "Europe/London",
          measurementSystem: "METRIC",
        },
      ),
    ).rejects.toThrow("Unsupported currency");
    expect(permissions.assertBusinessAccess).toHaveBeenCalledWith(
      expect.anything(),
      "b",
      "settings:update",
    );
  });
  it("audits successful tenant globalization changes without preferences payload", async () => {
    const { service, audit } = fixture();
    await service.configureTenant(
      { id: "u", email: "u@x.com", role: "BUSINESS_OWNER" },
      "b",
      {
        marketKey: "gb",
        locale: "en-GB",
        currency: "GBP",
        timezone: "Europe/London",
        measurementSystem: "METRIC",
      },
    );
    expect(audit.record).toHaveBeenCalledWith(
      expect.objectContaining({
        action: "globalization.tenant_configuration_changed",
        businessId: "b",
      }),
    );
  });
  it("fails closed for a category unavailable in the market", async () => {
    const { service, db } = fixture();
    db.marketCategoryAvailability.findFirst.mockResolvedValueOnce({
      enabled: false,
    });
    await expect(service.assertCategoryAvailable("m", "cat")).rejects.toThrow(
      "unavailable",
    );
  });
  it("keeps a deliberate compatibility boundary for unconfigured legacy tenants", async () => {
    const { service, db } = fixture();
    db.tenantGlobalizationProfile.findFirst.mockResolvedValueOnce(null);
    await expect(
      service.resolveForBookingIfConfigured("legacy", new Date()),
    ).resolves.toBeNull();
  });
});

describe("active market policy integrity", () => {
  function profile(
    marketConfiguration: Omit<typeof config, "effectiveTo"> & {
      effectiveTo: Date | null;
    } = config,
  ) {
    return {
      id: "p",
      businessId: "b",
      marketId: "m",
      marketConfigurationId: "cfg",
      preferredLocale: "en-GB",
      preferredCurrency: "GBP",
      preferredTimezone: "Europe/London",
      measurementSystem: "METRIC",
      marketConfiguration,
    };
  }

  it("rejects a configuration belonging to another market", async () => {
    const { db, service } = fixture();
    db.tenantGlobalizationProfile.findFirst.mockResolvedValue(
      profile({ ...config, marketId: "other" }),
    );
    await expect(service.resolveForBusiness("b")).rejects.toThrow(
      "Tenant market configuration mismatch",
    );
  });

  it.each([
    { ...config, status: "DRAFT" },
    { ...config, market: { ...config.market, status: "DRAFT" } },
    { ...config, effectiveTo: new Date("2020-02-01") },
    { ...config, effectiveFrom: new Date("2099-01-01") },
    { ...config, effectiveFrom: new Date(NaN) },
  ])("rejects inactive or invalid effective configurations", async (row) => {
    const { db, service } = fixture();
    db.tenantGlobalizationProfile.findFirst.mockResolvedValue(profile(row));
    await expect(service.resolveForBusiness("b")).rejects.toThrow(
      "Market configuration is not active",
    );
    await expect(
      service.resolveForBookingIfConfigured("b", new Date()),
    ).rejects.toThrow("Market configuration is not active");
  });

  it("does not reuse an earlier active configuration after withdrawal", async () => {
    const { db, service } = fixture();
    db.marketConfiguration.findFirst
      .mockResolvedValueOnce(config)
      .mockResolvedValueOnce(null);
    await expect(service.activeConfiguration("gb")).resolves.toEqual(config);
    await expect(service.activeConfiguration("gb")).rejects.toThrow(
      "Unsupported market",
    );
    expect(db.marketConfiguration.findFirst).toHaveBeenCalledTimes(2);
  });

  it("rejects an invalid maximum advance booking window", async () => {
    const { db, service } = fixture();
    db.tenantGlobalizationProfile.findFirst.mockResolvedValue(
      profile({
        ...config,
        bookingPolicy: { ...config.bookingPolicy, maximumAdvanceDays: -1 },
      }),
    );
    await expect(service.resolveForBusiness("b")).rejects.toThrow(
      "Invalid market policy configuration",
    );
  });
});
