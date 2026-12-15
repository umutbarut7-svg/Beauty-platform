import { describe, it, expect, vi } from "vitest";
import {
  campaignShareLink,
  campaignLinkExpiry,
  issueCampaignLink,
  parseCampaignLink,
  campaignBookingFields,
  withdrawCampaignMeasurement,
  readCampaignSummary,
} from "./campaign-link.js";
const origin = "https://links.orzell.app",
  target = { businessId: "b", serviceId: "s" },
  token = "A".repeat(43);
describe("campaign sharing and explicit measurement", () => {
  it("roundtrips opaque reference, rejects ambiguous or foreign links", () => {
    const url = campaignShareLink(origin, target, token);
    expect(parseCampaignLink(url, origin)).toEqual({ target, token });
    expect(parseCampaignLink(url + "&campaign=" + token, origin)).toBeNull();
    expect(parseCampaignLink(url, "https://other.example")).toBeNull();
  });
  it("does not send any campaign data without explicit consent", () => {
    expect(campaignBookingFields(token, false)).toEqual({});
    expect(campaignBookingFields(token, true)).toEqual({
      campaignReference: token,
      campaignConsent: "CAMPAIGN_MEASUREMENT_V1",
    });
    expect(() => campaignBookingFields(null, true)).toThrow();
  });
  it("bounds expiry and checks the public origin before issuing a link", async () => {
    const now = Date.parse("2026-12-12T10:00:00Z");
    const sooner = "2026-12-13T10:00:00.000Z";
    expect(campaignLinkExpiry(sooner, now)).toBe(sooner);
    expect(campaignLinkExpiry(null, now)).toBe("2026-12-19T10:00:00.000Z");
    expect(() => campaignLinkExpiry("2026-12-12T10:00:00Z", now)).toThrow();
    const request = vi.fn();
    await expect(
      issueCampaignLink(
        { request },
        "b",
        "c",
        "s",
        sooner,
        "http://untrusted.test",
      ),
    ).rejects.toThrow("HTTPS");
    expect(request).not.toHaveBeenCalled();
  });
  it("requires exact own withdrawal receipt", async () => {
    const request = vi.fn().mockResolvedValue({
      actorId: "other",
      businessId: "b",
      appointmentId: "a",
      removed: true,
    });
    await expect(
      withdrawCampaignMeasurement({ request }, "b", "a", "u"),
    ).rejects.toThrow("receipt");
  });
  it("preserves integer campaign amounts by currency and rejects inconsistent or duplicated rows", async () => {
    const row = {
      campaignId: "campaign",
      campaignName: "CI campaign",
      currency: "TRY",
      collectedMinor: "9007199254740998",
      refundedMinor: "2",
      netMinor: "9007199254740996",
    };
    const summary = {
      businessId: "b",
      metric: "CONSENTED_BOOKING_LINKS",
      attributionStatus: "NOT_VERIFIED",
      linked: 1,
      completed: 1,
      since: "2026-11-15T00:00:00Z",
      until: "2026-12-15T00:00:00Z",
    };
    const read = (items: unknown[]) =>
      readCampaignSummary(
        {
          request: vi.fn().mockResolvedValue({
            ...summary,
            revenue: { items, truncated: false },
          }),
        },
        "b",
      );
    await expect(
      read([row, { ...row, currency: "EUR" }]),
    ).resolves.toMatchObject({
      revenue: { items: [row, { ...row, currency: "EUR" }] },
    });
    await expect(
      read([{ ...row, netMinor: "9007199254740997" }]),
    ).rejects.toThrow("revenue row");
    await expect(read([row, row])).rejects.toThrow("Duplicate");
  });
});

it.each([
  "fbclid",
  "igsh",
  "gclid",
  "gbraid",
  "wbraid",
  "ttclid",
  "si",
  "utm_source",
])("discards %s without changing booking scope or granting consent", (key) => {
  const base = campaignShareLink(origin, target, token);
  const decorated = base + "&" + key + "=sample_123";
  const parsed = parseCampaignLink(decorated, origin);
  expect(parsed).toEqual({ target, token });
  expect(campaignBookingFields(parsed?.token ?? null, false)).toEqual({});
  for (const suffix of [
    "&serviceId=elsewhere",
    "&redirect=other",
    "&" + key + "=again",
  ])
    expect(parseCampaignLink(decorated + suffix, origin)).toBeNull();
  expect(
    parseCampaignLink(base + "&" + key + "=https%3A%2F%2Fexample.test", origin),
  ).toBeNull();
});
