// Allocate space for Turkish labels without limiting system text scaling.
export function dockLayout(width: number, height: number, fontScale: number) {
  const scale = Math.max(1, fontScale);
  const room = Math.max(0, width - 12);
  const short = height < 420;
  return {
    compact: short || room / 5 < 65 * scale,
    tileWidth: Math.min(
      Math.max(65, Math.ceil(76 * scale)),
      Math.max(44, room - 12),
    ),
    menuHeight: Math.max(64, Math.floor(height * (short ? 0.38 : 0.42))),
  };
}
