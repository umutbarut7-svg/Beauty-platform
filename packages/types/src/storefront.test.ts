import { it, expect } from "vitest";
import { places, storefront, sectorPosition } from "./storefront.js";
it("only renders complete coordinates and secure public image URLs", () => {
  expect(
    storefront({
      latitude: null,
      longitude: 20,
      coverImageUrl: "javascript:bad",
    }),
  ).toEqual({});
  expect(
    storefront({ latitude: 91, longitude: 1, logoUrl: "https://127.0.0.1/a" }),
  ).toEqual({});
  expect(storefront({ logoUrl: "https://salon.example/a.jpg" }).cover).toBe(
    "https://salon.example/a.jpg",
  );
  expect(["Güzellik", "Spor", "Sağlık", "Diğer"].map(sectorPosition)).toEqual([
    0,
    1,
    2,
    null,
  ]);
});
it("centres single pins and retains each business at shared or adjacent locations", () => {
  const a = {
    businessId: "a",
    name: "A",
    point: { latitude: 40, longitude: 179.99 },
  };
  const b = {
    businessId: "b",
    name: "B",
    point: { latitude: 41, longitude: -179.99 },
  };
  expect(places([a])[0]).toMatchObject({ left: 50, top: 50 });
  const pins = places([
    a,
    b,
    { ...a, businessId: "c" },
    { businessId: "d", name: "D" },
  ]);
  expect(pins).toHaveLength(3);
  expect(pins[1]!.top).toBeLessThan(pins[0]!.top);
  expect(pins[1]!.left).toBeGreaterThan(pins[0]!.left);
  expect(pins[2]!.left).toEqual(pins[0]!.left);
});
