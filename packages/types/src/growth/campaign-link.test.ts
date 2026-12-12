import { describe, it, expect, vi } from "vitest";
import {
  campaignShareLink,
  campaignLinkExpiry,
  issueCampaignLink,
  parseCampaignLink,
  campaignBookingFields,
  withdrawCampaignMeasurement,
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
});
