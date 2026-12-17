import { describe, expect, it, vi } from "vitest";
import {
  parseBusinesses,
  parseSession,
  readBusinesses,
} from "./business-contract";
const b = {
  id: "business-a",
  name: "Salon A",
  currency: "TRY",
  timezone: "Europe/Istanbul",
  isVerified: false,
};
describe("web business scope", () => {
  it("accepts only unique validated business identifiers", () => {
    expect(parseBusinesses([b])).toEqual([b]);
    expect(() => parseBusinesses([b, b])).toThrow();
    expect(() => parseBusinesses([{ ...b, id: "../business-b" }])).toThrow();
    expect(() => parseBusinesses([{ ...b, currency: "tl" }])).toThrow();
  });
  it("does not trust unknown role or malformed session", () => {
    expect(parseSession({ id: "actor", role: "BUSINESS_OWNER" })).toEqual({
      id: "actor",
      role: "BUSINESS_OWNER",
    });
    expect(() => parseSession({ id: "actor", role: "ADMIN" })).toThrow();
  });
  it("retains only explicit boolean inventory management capability", () => {
    expect(parseBusinesses([{ ...b, canManageInventory: true }])).toEqual([
      { ...b, canManageInventory: true },
    ]);
    expect(parseBusinesses([{ ...b, canManageInventory: false }])).toEqual([
      { ...b, canManageInventory: false },
    ]);
    expect(parseBusinesses([{ ...b, canManageInventory: "true" }])).toEqual([
      b,
    ]);
  });
  it("retains a read capability separately without inferring write permissions", () => {
    expect(
      parseBusinesses([
        { ...b, canReadInventory: true, canManageInventory: false },
      ]),
    ).toEqual([{ ...b, canReadInventory: true, canManageInventory: false }]);
    expect(parseBusinesses([{ ...b, canReadInventory: "true" }])).toEqual([b]);
  });
  it("uses only the authenticated membership list endpoint", async () => {
    const request = vi.fn().mockResolvedValue([b]);
    await expect(readBusinesses({ request })).resolves.toEqual([b]);
    expect(request).toHaveBeenCalledExactlyOnceWith("/businesses");
  });
});
