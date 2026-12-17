import { describe, expect, it } from "vitest";
import {
  mapResults,
  orzellScore,
  streetScope,
  tileLoadStatus,
} from "./discovery-view";

const point = { latitude: 41, longitude: 29 };
const rows = [
  {
    businessId: "a",
    name: "A",
    point,
    city: "İstanbul",
    district: "Kadıköy",
    verified: true,
    rating: { average: 4.8, count: 11 },
    googleRating: { average: 4.1, count: 20 },
  },
  {
    businessId: "b",
    name: "B",
    point,
    city: "İstanbul",
    district: "Kadıköy",
    rating: { average: 3, count: 8 },
    googleRating: { average: 4.9, count: 5 },
  },
  {
    businessId: "c",
    name: "C",
    point,
    city: "İstanbul",
    district: "Beşiktaş",
    rating: { average: 99, count: 100 },
  },
  {
    businessId: "d",
    name: "D",
    city: "İstanbul",
    rating: { average: 5, count: 1 },
  },
];

describe("published map results", () => {
  it("uses real published coordinates and real region/verification filters", () => {
    expect(
      mapResults(rows, "all", "", "default").located.map((x) => x.businessId),
    ).toEqual(["a", "b", "c"]);
    expect(
      mapResults(
        rows,
        "verified",
        "Kadıköy · İstanbul",
        "default",
      ).filtered.map((x) => x.businessId),
    ).toEqual(["a"]);
  });
  it("keeps unpublished or invalid map points reachable outside the map", () => {
    const invalid = {
      businessId: "invalid",
      name: "Invalid",
      point: { latitude: 100, longitude: 29 },
    };
    const result = mapResults(
      [...rows, invalid],
      "verified",
      "Kadıköy · İstanbul",
      "google",
    );
    expect(result.filtered.map((row) => row.businessId)).toEqual(["a"]);
    expect(result.unlocated.map((row) => row.businessId)).toEqual([
      "d",
      "invalid",
    ]);
    expect(result.located.map((row) => row.businessId)).toEqual([
      "a",
      "b",
      "c",
    ]);
    expect(rows.map((row) => row.businessId)).toEqual(["a", "b", "c", "d"]);
  });
  it("sorts each rating source independently with unscored results last", () => {
    expect(
      mapResults(rows, "all", "", "orzell").filtered.map((x) => x.businessId),
    ).toEqual(["a", "b", "c"]);
    expect(
      mapResults(rows, "all", "", "google").filtered.map((x) => x.businessId),
    ).toEqual(["b", "a", "c"]);
    expect(rows.map((x) => x.businessId)).toEqual(["a", "b", "c", "d"]);
    expect(orzellScore({ average: 4, count: 0 })).toBeUndefined();
    expect(
      mapResults(
        [
          {
            businessId: "invalid",
            name: "Invalid",
            point: { latitude: 100, longitude: 29 },
          },
        ],
        "all",
        "",
        "default",
      ).located,
    ).toEqual([]);
  });
});

describe("explicit street-map viewport", () => {
  it("scopes opening to one published business and its exact coordinates", () => {
    const original = rows[0]!;
    expect(streetScope(original)).toBe(streetScope({ ...original }));
    expect(streetScope(original)).not.toBe(streetScope(rows[1]!));
    expect(streetScope(original)).not.toBe(
      streetScope({ ...original, point: { latitude: 41.01, longitude: 29 } }),
    );
    expect(
      streetScope({ ...original, point: { latitude: 86, longitude: 29 } }),
    ).toBe("");
    expect(streetScope(undefined)).toBe("");
  });

  it("does not present partial or failed tiles as a valid map", () => {
    const tiles = [{ url: "tile-a" }, { url: "tile-b" }];
    expect(tileLoadStatus([], new Set(), false)).toBe("loading");
    expect(tileLoadStatus(tiles, new Set(["old-tile", "tile-a"]), false)).toBe(
      "loading",
    );
    expect(tileLoadStatus(tiles, new Set(["tile-a", "tile-b"]), false)).toBe(
      "ready",
    );
    expect(tileLoadStatus(tiles, new Set(["tile-a", "tile-b"]), true)).toBe(
      "failed",
    );
  });
});
