import { expect, it } from "vitest";
import { basketServiceLabel } from "./booking-options";
it("retains the variant and measurement without repeating existing labels", () => {
  const item = {
    name: "Kaynak · Mikro · Gold",
    subgroup: "Mikro",
    series: "gold",
    modelName: "Dalgalı",
    measure: "adet · 50–65 cm",
  };
  expect(basketServiceLabel(item)).toBe(
    "Kaynak · Mikro · Gold · Dalgalı · adet · 50–65 cm",
  );
  expect(
    basketServiceLabel({ ...item, name: "Kaynak", series: "Silver" }),
  ).toBe("Kaynak · Mikro · Silver · Dalgalı · adet · 50–65 cm");
});
it("keeps plain services and distinguishes overlapping model names", () => {
  expect(basketServiceLabel({ name: "Fön" })).toBe("Fön");
  expect(basketServiceLabel({ name: "Bakım · XL", modelName: "L" })).toBe(
    "Bakım · XL · L",
  );
});
