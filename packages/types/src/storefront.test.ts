import { it, expect } from "vitest";
import {
  streetTiles,
  directions,
  visible,
  places,
  storefront,
  sectorPosition,
} from "./storefront.js";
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

it("requests only visible street tiles and wraps at the date line", () => {
  const at = { latitude: 0, longitude: 0 };
  const tiles = streetTiles(at, 320, 16);
  expect(tiles).toHaveLength(4);
  expect(tiles[0]).toEqual({
    url: "https://tile.openstreetmap.org/16/32767/32767.png",
    left: -96,
    top: -128,
  });
  expect(streetTiles({ ...at, longitude: 180 }, 320, 16)).toEqual(
    streetTiles({ ...at, longitude: -180 }, 320, 16),
  );
  for (const zoom of [13, 18.5, 19, NaN])
    expect(streetTiles(at, 320, zoom)).toEqual([]);
  expect(streetTiles(at, Infinity, 16)).toEqual([]);
  expect(streetTiles({ ...at, latitude: 89 }, 320, 16)).toEqual([]);
  expect(directions({ ...at, latitude: NaN })).toBeNull();
  expect(directions(at)).toBe(
    "https://www.google.com/maps/dir/?api=1&destination=0%2C0",
  );
});
it("filters the same results for map and cards without reordering", () => {
  const a = { cover: "https://example.org/cover.png", verified: true };
  const b = { point: { latitude: 0, longitude: 0 } };
  expect(visible([a, b], "verified")).toEqual([a]);
  expect(visible([a, b], "point")).toEqual([b]);
  expect(visible([a, b], "cover")).toEqual([a]);
  expect(visible([a, b], "all")).toEqual([a, b]);
});
