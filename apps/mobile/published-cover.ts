import { storefront } from "@beauty-platform/types";

// The freshly read catalogue is authoritative: a previously discovered
// image may have been removed by the business since the search.
export function catalogueCover(catalog: {
  coverImageUrl?: unknown;
  logoUrl?: unknown;
}) {
  return storefront.storefront(catalog).cover;
}

// Explicit bounded dimensions also work in WebEngines without aspect-ratio.
export function coverHeight(width: number, ratio: number) {
  if (!Number.isFinite(width) || width <= 0) width = 320;
  if (!Number.isFinite(ratio) || ratio <= 0) ratio = 1.85;
  return Math.max(112, Math.min(330, Math.round(width / ratio)));
}
