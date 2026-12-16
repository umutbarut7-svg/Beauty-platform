import { expect, it } from "vitest";
import { streetMarkers, streetTiles } from "./storefront";
const center = { latitude: 40.99, longitude: 29.03 };
const row = (id: string, latitude: number, longitude: number) => ({
  businessId: id,
  name: id,
  point: { latitude, longitude },
});
it("aligns published street pins with visible tile pixels instead of schematic percentages", () => {
  const rows = [
    row("center", center.latitude, center.longitude),
    row("east", center.latitude, center.longitude + 0.001),
    row("north", center.latitude + 0.001, center.longitude),
    row("far", 45, 40),
  ];
  const markers = streetMarkers(center, 360, 16, rows);
  expect(markers.map((x) => x.row.businessId)).toEqual([
    "center",
    "east",
    "north",
  ]);
  expect(markers[0]!.left).toBeCloseTo(180, 0);
  expect(markers[0]!.top).toBeCloseTo(128, 0);
  expect(markers[1]!.left).toBeGreaterThan(markers[0]!.left);
  expect(markers[2]!.top).toBeLessThan(markers[0]!.top);
  const tiles = streetTiles(center, 360, 16);
  expect(tiles.length).toBeLessThanOrEqual(6);
  expect(
    tiles.every((tile) =>
      tile.url.startsWith("https://tile.openstreetmap.org/16/"),
    ),
  ).toBe(true);
  expect(
    markers.every((marker) =>
      tiles.some(
        (tile) =>
          marker.left >= tile.left &&
          marker.left < tile.left + 256 &&
          marker.top >= tile.top &&
          marker.top < tile.top + 256,
      ),
    ),
  ).toBe(true);
});
it("wraps antimeridian longitudes and never invents markers outside the viewport", () => {
  const point = { latitude: 0, longitude: 179.9999 };
  const markers = streetMarkers(point, 360, 16, [
    row("west", 0, -179.9999),
    row("far", 0, -160),
  ]);
  expect(markers.map((x) => x.row.businessId)).toEqual(["west"]);
  expect(markers[0]!.left).toBeGreaterThan(180);
  const tiles = streetTiles(point, 360, 16);
  expect(tiles.some((tile) => tile.url.includes("/16/0/"))).toBe(true);
  expect(tiles.some((tile) => tile.url.includes("/16/65535/"))).toBe(true);
});
it("does not fetch or project invalid, unmeasured or unsupported viewports", () => {
  for (const [point, width, zoom] of [
    [center, 0, 16],
    [center, 1025, 16],
    [center, 360, 19],
    [{ latitude: 89, longitude: 0 }, 360, 16],
    [{ latitude: 0, longitude: 181 }, 360, 16],
  ] as const) {
    expect(streetTiles(point, width, zoom)).toEqual([]);
    expect(streetMarkers(point, width, zoom, [row("a", 0, 0)])).toEqual([]);
  }
});
