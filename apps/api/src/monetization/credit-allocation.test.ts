import { describe, expect, it } from "vitest";
import { allocatedCreditBalance } from "./credit-allocation.js";
const now = new Date("2026-12-07T00:00:00Z");
const grant = (id: string, expiresAt: Date | null, consumed: bigint) => ({
  id, expiresAt, currency: "TRY", amountMinor: 1000n,
  consumptions: [{ id: id + "-use", amountMinor: consumed }],
});
describe("allocated credit balance", () => {
  it("does not subtract expired grant consumption from active credit", () => {
    expect(allocatedCreditBalance([grant("old", now, 900n), grant("new", null, 200n)], "TRY", now)).toBe(800n);
  });
  it("rejects over-consumed expired grants", () => {
    expect(() => allocatedCreditBalance([grant("old", now, 1001n)], "TRY", now)).toThrow("over-consumed");
  });
  it("rejects duplicate grants", () => {
    expect(() => allocatedCreditBalance([grant("a", null, 0n), grant("a", null, 0n)], "TRY", now)).toThrow("Invalid credit grant");
  });
});
