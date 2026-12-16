import { expect, it } from "vitest";
import { menuServices, serviceFamilies } from "./service-menu-filter";
import type { MvpCatalog } from "@beauty-platform/types";
type Service = MvpCatalog["services"][number];
const row = (
  id: string,
  name: string,
  fields: Partial<Service> = {},
): Service => ({
  id,
  name,
  price: "120",
  currency: "TRY",
  durationMinutes: 65,
  ...fields,
});
const rows = [
  row("1", "Kaynak · Doğal", {
    serviceGroup: "Kaynak",
    subgroup: "Mikro",
    series: "Silver",
    modelName: "Doğal",
    measure: "adet · 50–65 cm",
  }),
  row("2", "Kaynak · Ombreli", {
    serviceGroup: "Kaynak",
    subgroup: "Mikro",
    series: "Gold",
    modelName: "Ombreli",
    measure: "adet · 50–65 cm",
  }),
  row("3", "Işıltılı saç", {
    serviceGroup: "Renklendirme",
    series: "Standart",
  }),
  row("4", "Kesim"),
];
it("uses only published families and preserves standalone choices and source identity", () => {
  expect(serviceFamilies(rows)).toEqual(["Kaynak", "Renklendirme"]);
  expect(menuServices(rows, "", "")).toEqual(rows);
  expect(menuServices(rows, "Kaynak", "").map((x) => x.id)).toEqual(["1", "2"]);
  expect(menuServices(rows, "Kaynak", "")[0]).toBe(rows[0]);
});
it("finds explicit series, model and measures with Turkish local search", () => {
  expect(menuServices(rows, "", "SİLVER mikro 50–65")).toEqual([rows[0]]);
  expect(menuServices(rows, "", "ISILTILI SAC")).toEqual([rows[2]]);
  expect(menuServices(rows, "Kaynak", "gold ombreli")).toEqual([rows[1]]);
  expect(menuServices(rows, "", "kesim")).toEqual([rows[3]]);
});
it("never escapes current expert-filtered services, stale families or an unmatched query", () => {
  expect(menuServices(rows.slice(2), "Kaynak", "")).toEqual(rows.slice(2));
  expect(menuServices(rows.slice(1), "", "silver")).toEqual([]);
  expect(menuServices(rows, "Renklendirme", "gold")).toEqual([]);
  expect(menuServices(rows, "", "önerilen tıbbi işlem")).toEqual([]);
});
