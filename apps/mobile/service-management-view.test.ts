import { expect, it } from "vitest";
import type { businessManagement as m } from "@beauty-platform/types";
import { managementServiceGroups } from "./service-management-view";
const base: m.Service = {
  id: "1",
  categoryId: "hair",
  name: "Mikro kaynak · Gold · Doğal",
  serviceGroup: "Mikro kaynak",
  subgroup: "Mikro",
  series: "Gold",
  modelName: "Doğal",
  measure: "adet · 50–65 cm",
  price: "70",
  currency: "TRY",
  durationMinutes: 65,
  isActive: true,
  isBookable: true,
};
it("preserves exact model ids and separates different categories and single services", () => {
  const rows = [
    base,
    {
      ...base,
      id: "2",
      series: "Silver",
      modelName: "Ombreli",
      isBookable: false,
    },
    { ...base, id: "3", categoryId: "other" },
    { ...base, id: "4", serviceGroup: null, name: "Kesim" },
  ];
  expect(
    managementServiceGroups(rows, "").map((g) => g.rows.map((x) => x.id)),
  ).toEqual([["1", "2"], ["3"], ["4"]]);
  expect(managementServiceGroups(rows, "ombreli")[0]?.rows[0]?.id).toBe("2");
  expect(managementServiceGroups(rows, "")[0]?.rows[1]?.isBookable).toBe(false);
});
