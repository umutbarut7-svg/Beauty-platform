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
