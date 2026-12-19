import { expect, it } from "vitest";
import { publishedOptions } from "./care-catalog";
function group(name: string, parent: string, ...items: string[]) {
  return {
    id: "group",
    name,
    subcategories: [{ id: "p", name: parent }],
    serviceTypes: items.map((name, i) => ({
      id: "s" + i,
      subcategoryId: "p",
      name,
    })),
  };
}
it("only offers published, exact consultation types and never procedures", () => {
  const data = [
    group(
      "Güzellik",
      "Estetik",
      "Estetik ön görüşme",
      "Dolgu",
      "Estetik danışmanlık + botoks",
      "Botoks",
    ),
  ];
  expect(publishedOptions(data, "consultation")).toEqual([
    { id: "s0", field: "serviceTypeId", label: "Estetik ön görüşme · Estetik" },
  ]);
  expect(
    publishedOptions(
      [group("Sağlık", "Estetik", "Estetik danışmanlık")],
      "consultation",
    ),
  ).toEqual([]);
});
it("separates non-clinical areas and ignores medical or unrelated parents", () => {
  expect(
    publishedOptions([group("Spor", "Pilates", "Reformer Pilates")], "fitness"),
  ).toHaveLength(1);
  expect(
    publishedOptions([group("Güzellik", "Tırnak", "Manikür")], "nails"),
  ).toHaveLength(1);
  expect(
    publishedOptions([group("Güzellik", "Cilt bakımı", "Yüz bakımı")], "skin"),
  ).toHaveLength(1);
  expect(
    publishedOptions(
      [group("Güzellik", "Medikal estetik", "Yüz bakımı")],
      "skin",
    ),
  ).toHaveLength(0);
  expect(
    publishedOptions([group("Spor", "Pilates", "Pilates")], "skin"),
  ).toHaveLength(0);
});
it("rejects duplicate identifiers, missing links and forged paths", () => {
  const valid = group("Güzellik", "Estetik", "Estetik danışmanlık");
  expect(publishedOptions([valid, valid], "consultation")).toEqual([]);
  expect(
    publishedOptions([{ ...valid, subcategories: [] }], "consultation"),
  ).toEqual([]);
  expect(() =>
    publishedOptions([{ ...valid, id: "path/id" }], "consultation"),
  ).toThrow();
});

it("separates hair, nails and wellness from clinical requests", () => {
  expect(
    publishedOptions([group("Güzellik", "Kadın kuaförü", "Balyaj")], "hair"),
  ).toHaveLength(1);
  expect(
    publishedOptions([group("Güzellik", "Tırnak", "Manikür")], "beauty"),
  ).toEqual([]);
  expect(
    publishedOptions(
      [group("Wellness", "Spa", "Rahatlama masajı", "Medikal masaj")],
      "wellness",
    ),
  ).toHaveLength(1);
  expect(
    publishedOptions(
      [group("Sağlık", "Sağlık", "Sağlık danışmanlığı")],
      "health",
    ),
  ).toEqual([]);
  expect(
    publishedOptions(
      [group("Güzellik", "Medikal estetik", "Estetik ön görüşme")],
      "consultation",
    ),
  ).toEqual([]);
});
it("requires an unambiguous parent rather than an unsupported service name alone", () => {
  const skin = group("Güzellik", "Cilt bakımı", "Yüz bakımı");
  expect(
    publishedOptions(
      [
        {
          ...skin,
          serviceTypes: [{ id: "s0", name: "Yüz bakımı", subcategoryId: null }],
        },
      ],
      "skin",
    ),
  ).toEqual([]);
  expect(
    publishedOptions(
      [
        {
          ...skin,
          subcategories: [
            ...skin.subcategories,
            { id: "p", name: "Medikal estetik" },
          ],
        },
      ],
      "skin",
    ),
  ).toEqual([]);
  const sameGroup = {
    ...group("Spor", "Pilates", "Reformer Pilates"),
    serviceTypes: [
      { id: "other", name: "Reformer Pilates", subcategoryId: "p" },
    ],
  };
  expect(publishedOptions([skin, sameGroup], "skin")).toEqual([]);
});
