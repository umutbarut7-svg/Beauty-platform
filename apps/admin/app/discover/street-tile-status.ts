// A pin is meaningful only on a fully loaded street viewport. A partial or
// failed tile response must not turn a schematic point into a live map.
export function streetTileStatus(
  tiles: readonly { url: string }[],
  loaded: ReadonlySet<string>,
  failed: boolean,
): "loading" | "ready" | "failed" {
  if (failed) return "failed";
  return tiles.length > 0 && tiles.every(({ url }) => loaded.has(url))
    ? "ready"
    : "loading";
}
