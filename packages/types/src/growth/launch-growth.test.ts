import { describe, it, expect, vi } from "vitest";
import {
  parseInterest,
  setInterest,
  parsePreview,
  referralShareUrl,
  seoAllowed,
} from "./launch-growth.js";
describe("launch growth boundaries", () => {
  it("requires explicit opt-in and exact own receipt", async () => {
    const request = vi.fn().mockResolvedValue({
      actorId: "other",
      registered: true,
      registeredAt: "2026-12-09T10:00:00Z",
      joiningEnabled: true,
    });
    await expect(setInterest({ request }, "u", true, false)).rejects.toThrow();
    expect(request).not.toHaveBeenCalled();
    await expect(setInterest({ request }, "u", true, true)).rejects.toThrow(
      "receipt",
    );
    expect(() =>
      parseInterest(
        {
          actorId: "u",
          registered: false,
          registeredAt: null,
          joiningEnabled: false,
        },
        "u",
      ),
    ).not.toThrow();
  });
  it("uses exact public code and safe origin without attribution claims", () => {
    expect(referralShareUrl("https://links.orzell.app", "ABC123")).toBe(
      "https://links.orzell.app/r/ABC123",
    );
    expect(() =>
      referralShareUrl("https://links.orzell.app/evil", "ABC123"),
    ).toThrow();
    expect(() =>
      parsePreview(
        {
          code: "ABC123",
          businessName: "Salon",
          expiresAt: null,
          attribution: "VERIFIED",
        },
        "ABC123",
      ),
    ).toThrow();
  });
  it("keeps SEO closed unless explicitly enabled on a clean public page", () => {
    expect(seoAllowed(undefined, true)).toBe(false);
    expect(seoAllowed("true", false)).toBe(false);
    expect(seoAllowed("true", true)).toBe(true);
  });
});
