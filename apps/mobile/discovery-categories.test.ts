import { describe, expect, it } from "vitest";
import { discoveryCategories } from "@beauty-platform/types";
const { discoveryQueryParams, parseDiscoveryCategories } = discoveryCategories;

describe("mobile sector discovery", () => {
  it("reads the live hierarchy and excludes services outside its active subcategories", () => {
    const category = {
      id: "sport",
      name: "Spor",
      subcategories: [{ id: "training", name: "Antrenman" }],
      serviceTypes: [
        { id: "one", name: "Özel ders", subcategoryId: "training" },
        { id: "two", name: "Grup dersi", subcategoryId: null },
        { id: "other", name: "Başka kategori", subcategoryId: "outside" },
      ],
    };
    expect(parseDiscoveryCategories([category])).toEqual([
      { ...category, serviceTypes: category.serviceTypes.slice(0, 2) },
    ]);
    expect(() =>
      parseDiscoveryCategories([{ ...category, id: "../bad" }]),
    ).toThrow();
  });

  it("binds service scope to first and next pages without filtering another discovery mode", () => {
    const filter = {
      label: "Özel ders",
      field: "serviceTypeId",
      id: "one",
    } as const;
    expect(discoveryQueryParams("service", "", filter).toString()).toBe(
      "limit=20&serviceTypeId=one",
    );
    expect(
      discoveryQueryParams("service", " grup ", filter, "page").toString(),
    ).toBe("limit=20&service=grup&serviceTypeId=one&cursor=page");
    expect(discoveryQueryParams("business", " salon ", filter).toString()).toBe(
      "limit=20&business=salon",
    );
  });
});
