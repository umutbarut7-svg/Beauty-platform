import { expect, it } from "vitest";
import { planCategories, planDiscoveryChoices } from "./care-catalog";
const group = {
  name: "Güzellik",
  id: "g",
  subcategories: [
    { id: "h", name: "Kadın Kuaförü" },
    { id: "c", name: "Cilt Bakımı" },
    { id: "other", name: "Medikal estetik" },
  ],
  serviceTypes: [
    { id: "1", name: "Balyaj", subcategoryId: "h" },
    { id: "2", name: "Cilt bakımı", subcategoryId: "c" },
    { id: "3", name: "Cilt bakımı", subcategoryId: "other" },
  ],
};
it("keeps the published parent and exact area, preferring a precise service", () => {
  expect(planCategories([group], "hair", " BALYAJ ")).toEqual([
    { id: "1", field: "serviceTypeId", label: "Balyaj · Kadın Kuaförü" },
  ]);
  expect(
    planCategories([group], "skin", "CİLT BAKIMI").map((x) => x.id),
  ).toEqual(["2"]);
  expect(planCategories([group], "hair", "Cilt bakımı")).toEqual([]);
});
it("does not infer procedures from concerns or negative and compound goals", () => {
  for (const goal of [
    "akne",
    "botoks",
    "balyaj istemiyorum",
    "balyaj ve kesim",
    "cilt bakımı değil",
    "saç dökülmesi",
  ])
    expect(planCategories([group], "skin", goal)).toEqual([]);
  expect(planCategories([group], "hair", "balyaj istemiyorum")).toEqual([]);
  expect(
    planCategories([{ ...group, name: "Sağlık" }], "skin", "Cilt bakımı"),
  ).toEqual([]);
});
it("rejects missing or ambiguous categories and malformed IDs", () => {
  expect(planCategories([], "hair", "Balyaj")).toEqual([]);
  expect(planCategories([group, group], "hair", "Balyaj")).toEqual([]);
  expect(() =>
    planCategories([{ ...group, id: "../test" }], "hair", "Balyaj"),
  ).toThrow();
});

it("requires a named non-clinical nail service in its published parent", () => {
  const raw = [
    {
      ...group,
      subcategories: [
        ...group.subcategories,
        { id: "n", name: "Tırnak bakımı" },
      ],
      serviceTypes: [
        ...group.serviceTypes,
        { id: "4", name: "Manikür", subcategoryId: "n" },
        { id: "5", name: "Manikür", subcategoryId: "other" },
      ],
    },
  ];
  expect(planCategories(raw, "nail", "Manikür").map((x) => x.id)).toEqual([
    "4",
  ]);
  expect(planCategories(raw, "nail", "tırnak mantarı")).toEqual([]);
  expect(planCategories(raw, "skin", "Manikür")).toEqual([]);
});

it("rejects unclassified services, duplicate identifiers across groups, and broad subcategory fallbacks", () => {
  const unclassified = {
    ...group,
    serviceTypes: [{ id: "u", name: "Cilt bakımı", subcategoryId: null }],
  };
  expect(planCategories([unclassified], "skin", "Cilt bakımı")).toEqual([]);
  const duplicateId = {
    ...group,
    id: "g2",
    name: "Spor",
    subcategories: [{ id: "p", name: "Pilates" }],
    serviceTypes: [{ id: "2", name: "Pilates", subcategoryId: "p" }],
  };
  expect(planCategories([group, duplicateId], "skin", "Cilt bakımı")).toEqual(
    [],
  );
  const duplicateParent = {
    ...duplicateId,
    subcategories: [{ id: "c", name: "Yoga" }],
    serviceTypes: [],
  };
  expect(
    planCategories([group, duplicateParent], "skin", "Cilt bakımı"),
  ).toEqual([]);
});

it("offers separately labelled manual choices only within the selected published area", () => {
  expect(planDiscoveryChoices([group], "hair", "balyaj")).toEqual({
    exact: [
      { id: "1", field: "serviceTypeId", label: "Balyaj · Kadın Kuaförü" },
    ],
    manual: [],
  });
  expect(planDiscoveryChoices([group], "skin", "akne")).toEqual({
    exact: [],
    manual: [
      { id: "2", field: "serviceTypeId", label: "Cilt bakımı · Cilt Bakımı" },
    ],
  });
  expect(
    planDiscoveryChoices([group], "hair", "balyaj istemiyorum").exact,
  ).toEqual([]);
  expect(planDiscoveryChoices([group], "nail", "manikür")).toEqual({
    exact: [],
    manual: [],
  });
  expect(() => planDiscoveryChoices(null, "hair", "balyaj")).toThrow();
});
it("allows exact explicit hair-colour goals only when correctly classified", () => {
  const catalog = [
    {
      ...group,
      serviceTypes: [
        ...group.serviceTypes,
        { id: "4", name: "Babylight", subcategoryId: "h" },
        { id: "5", name: "Cila", subcategoryId: "other" },
      ],
    },
  ];
  expect(planCategories(catalog, "hair", "babylight").map((x) => x.id)).toEqual(
    ["4"],
  );
  expect(planCategories(catalog, "hair", "cila")).toEqual([]);
});
