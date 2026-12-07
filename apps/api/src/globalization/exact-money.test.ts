import { describe, expect, it } from "vitest";
import { scale, roundHalfAway, decimalMinor, convertMinor, usageNumerator } from "./exact-money.js";
describe("exact money", () => {
  it("supports zero and three decimal currencies", () => { expect(scale(0)).toBe(1n); expect(scale(3)).toBe(1000n); });
  it("rejects invalid exponent", () => expect(() => scale(-1)).toThrow());
  it("rounds signed ties symmetrically", () => { expect(roundHalfAway(5n,2n)).toBe(3n); expect(roundHalfAway(-5n,2n)).toBe(-3n); });
  it("formats large amounts exactly", () => expect(decimalMinor(9007199254740993123n,2)).toBe("90071992547409931.23"));
  it("formats negative subunit", () => expect(decimalMinor(-1n,3)).toBe("-0.001"));
  it("converts different exponents", () => expect(convertMinor(100n,"2.5",2,3)).toBe(2500n));
  it("rejects zero rate", () => expect(() => convertMinor(1n,"0",2,2)).toThrow());
  it("accumulates exact usage", () => expect(usageNumerator(2n,3n,1n,4n,5n,6n)).toBe(6000023n));
  it("rejects negative usage", () => expect(() => usageNumerator(-1n,0n,0n,1n,1n,1n)).toThrow());
});
