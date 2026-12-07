import { describe, expect, it } from "vitest";
import { isCalendarDate, isCategoryEnabled } from "./category-scope.js";
import type { CategoryScope } from "./category-scope.js";

const scope: CategoryScope = {
  businessId: "business",
  categoryId: "category",
  subcategoryId: "sub",
  serviceTypeId: "type",
};
const parent = { ...scope, subcategoryId: null, serviceTypeId: null, enabled: true };

describe("category scope", () => {
  it("allows enabled parent", () => {
    expect(isCategoryEnabled(scope, [parent])).toBe(true);
  });
  it("denies missing configuration", () => {
    expect(isCategoryEnabled(scope, [])).toBe(false);
  });
  it("denies foreign tenant", () => {
    expect(isCategoryEnabled(scope, [{ ...parent, businessId: "other" }])).toBe(false);
  });
  it("denies unrelated subcategory", () => {
    expect(isCategoryEnabled(scope, [{ ...parent, subcategoryId: "other" }])).toBe(false);
  });
  it("denies unrelated service type", () => {
    expect(isCategoryEnabled(scope, [{ ...parent, serviceTypeId: "other" }])).toBe(false);
  });
  it("preserves explicit ancestor denial", () => {
    expect(isCategoryEnabled(scope, [{ ...parent, enabled: false }, { ...scope, enabled: true }])).toBe(false);
  });
  it("preserves explicit service denial", () => {
    expect(isCategoryEnabled(scope, [parent, { ...scope, enabled: false }])).toBe(false);
  });
  it.each(["2024-02-29", "2026-12-07"])("accepts %s", (value) => {
    expect(isCalendarDate(value)).toBe(true);
  });
  it.each(["2026-02-29", "2026-04-31", "2026-13-01", "2026-1-01"])("rejects %s", (value) => {
    expect(isCalendarDate(value)).toBe(false);
  });
});
