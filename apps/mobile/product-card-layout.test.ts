import { describe, expect, it } from "vitest";
import { compactProductCard } from "./product-card-layout";

describe("product card layout", () => {
  it("keeps the standard storefront layout at normal text sizes", () => {
    expect(compactProductCard(320, 1)).toBe(false);
    expect(compactProductCard(300, 1.2)).toBe(false);
  });

  it("stacks the card on a narrow container or with larger system text", () => {
    expect(compactProductCard(299, 1)).toBe(true);
    expect(compactProductCard(390, 1.3)).toBe(true);
    expect(compactProductCard(430, 2)).toBe(true);
  });
});
