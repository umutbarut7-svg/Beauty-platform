import { describe, expect, it } from "vitest";
import { storefront } from "@beauty-platform/types";
import { streetTileStatus } from "./street-tile-status";

const point = { latitude: 41.02, longitude: 29.01 };
const tiles = storefront.streetTiles(point, 390, 16);
const complete = new Set(tiles.map(({ url }) => url));

describe("street map viewport readiness", () => {
  it("requires every visible tile, not just the first or a matching count", () => {
    expect(tiles.length).toBeGreaterThan(1);
    expect(streetTileStatus([], complete, false)).toBe("loading");
    expect(streetTileStatus(tiles, new Set(), false)).toBe("loading");
    expect(
      streetTileStatus(tiles, new Set([tiles[0]!.url, "unrelated"]), false),
    ).toBe("loading");
    expect(streetTileStatus(tiles, complete, false)).toBe("ready");
  });

  it("never presents a valid point on a failed or previous zoom viewport", () => {
    expect(streetTileStatus(tiles, complete, true)).toBe("failed");
    expect(
      streetTileStatus(storefront.streetTiles(point, 390, 17), complete, false),
    ).toBe("loading");
    expect(streetTileStatus(tiles, new Set(), false)).toBe("loading");
  });
});
