export type Storefront = {
  cover?: string;
  point?: { latitude: number; longitude: number };
};
export function storefront(raw: {
  coverImageUrl?: unknown;
  logoUrl?: unknown;
  latitude?: unknown;
  longitude?: unknown;
}): Storefront {
  const { latitude, longitude } = raw;
  const view: Storefront = {};
  for (const src of [raw.coverImageUrl, raw.logoUrl]) {
    if (typeof src !== "string" || src.length > 2048) continue;
    try {
      const url = new URL(src);
      if (
        url.protocol !== "https:" ||
        url.username ||
        url.password ||
        url.port ||
        !url.hostname.includes(".") ||
        /^[\d.]+$|\.local$|\.localhost$/.test(url.hostname)
      )
        continue;
      view.cover = url.href;
      break;
    } catch {
      continue;
    }
  }
  if (
    typeof latitude === "number" &&
    typeof longitude === "number" &&
    Math.abs(latitude) <= 90 &&
    Math.abs(longitude) <= 180
  )
    view.point = { latitude, longitude };
  return view;
}

export function sectorPosition(label: string) {
  const name = label.toLocaleLowerCase("tr");
  return /güzellik|beauty|kuaför/.test(name)
    ? 0
    : /spor|fitness/.test(name)
      ? 1
      : /sağlık|health/.test(name)
        ? 2
        : null;
}

// Equirectangular local coordinates with a common scale on both axes.
export function places<
  T extends Storefront & { businessId: string; name: string },
>(rows: readonly T[]) {
  const points = rows.flatMap((row) =>
    row.point ? [{ row, ...row.point }] : [],
  );
  if (!points.length) return [];
  const origin = points[0]!;
  const scale = Math.max(0.001, Math.cos((origin.latitude * Math.PI) / 180));
  const projected = points.map(({ row, latitude, longitude }) => ({
    row,
    x: (((longitude - origin.longitude + 540) % 360) - 180) * scale,
    y: origin.latitude - latitude,
  }));
  const xs = projected.map((p) => p.x),
    ys = projected.map((p) => p.y);
  const left = Math.min(...xs),
    right = Math.max(...xs),
    top = Math.min(...ys),
    bottom = Math.max(...ys);
  const span = Math.max(0.001, (right - left) / 2, bottom - top);
  return projected.map(({ row, x, y }) => ({
    row,
    left: 50 + (42 * (x - (right + left) / 2)) / span,
    top: 50 + (80 * (y - (bottom + top) / 2)) / span,
  }));
}

type Point = NonNullable<Storefront["point"]>;
export function directions(
  point: Point,
  provider: "google" | "apple" = "google",
) {
  const safe = storefront(point).point;
  if (!safe) return null;
  if (provider === "apple")
    return `https://maps.apple.com/?daddr=${safe.latitude}%2C${safe.longitude}`;
  if (provider !== "google") return null;
  return `https://www.google.com/maps/dir/?api=1&destination=${safe.latitude}%2C${safe.longitude}`;
}

// A fixed-height Web Mercator viewport. Fetch only visible tiles on explicit
// request. No user position, query, business identifiers or application token.
function streetPixel(point: Point, zoom: number) {
  if (
    !storefront(point).point ||
    Math.abs(point.latitude) > 85 ||
    !Number.isInteger(zoom) ||
    zoom < 14 ||
    zoom > 18
  )
    return null;
  const world = 2 ** zoom * 256;
  return {
    world,
    x: ((point.longitude + 180) / 360) * world,
    y:
      ((1 - Math.asinh(Math.tan((point.latitude * Math.PI) / 180)) / Math.PI) *
        world) /
      2,
  };
}
function streetViewport(point: Point, width: number, zoom: number) {
  const center = streetPixel(point, zoom);
  if (!center || !Number.isInteger(width) || width <= 0 || width > 1024)
    return null;
  return {
    ...center,
    left: Math.round(center.x - width / 2),
    top: Math.round(center.y - 128),
  };
}
// Public business points only; use the very same pixel transform as the tiles.
// Positions outside the viewport are not moved or clamped to fake locations.
export function streetMarkers<
  T extends Storefront & { businessId: string; name: string },
>(center: Point, width: number, zoom: number, rows: readonly T[]) {
  const view = streetViewport(center, width, zoom);
  if (!view) return [];
  return rows.flatMap((row) => {
    const point = row.point && streetPixel(row.point, zoom);
    if (!point) return [];
    const dx =
      ((point.x - view.x + view.world * 1.5) % view.world) - view.world / 2;
    const left = view.x + dx - view.left,
      top = point.y - view.top;
    return left >= 0 && left <= width && top >= 0 && top <= 256
      ? [{ row, left, top }]
      : [];
  });
}
export function streetTiles(point: Point, width: number, zoom: number) {
  const tiles: { url: string; left: number; top: number }[] = [];
  const view = streetViewport(point, width, zoom);
  if (!view) return tiles;
  const n = 2 ** zoom,
    x = view.left,
    y = view.top;
  for (let col = Math.floor(x / 256); col * 256 < x + width; col++) {
    for (let row = Math.floor(y / 256); row * 256 < y + 256; row++) {
      if (row < 0 || row >= n) continue;
      const wrapped = (col + n) % n;
      tiles.push({
        url: `https://tile.openstreetmap.org/${zoom}/${wrapped}/${row}.png`,
        left: col * 256 - x,
        top: row * 256 - y,
      });
    }
  }
  return tiles;
}

export const facets = [
  ["all", "Tümü"],
  ["cover", "Fotoğraflı"],
  ["point", "Konumlu"],
  ["verified", "Doğrulanmış"],
] as const;
export type Facet = (typeof facets)[number][0];
export function visible<T extends Storefront & { verified?: boolean }>(
  rows: readonly T[],
  filter: Facet,
) {
  return rows.filter((row) => filter === "all" || !!row[filter]);
}
