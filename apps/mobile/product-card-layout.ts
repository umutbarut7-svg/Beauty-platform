// Use actual card-container width, not merely the device's screen width.
// Large system text must not compete with a fixed thumbnail or two actions.
export function compactProductCard(width: number, fontScale: number): boolean {
  return width < 300 || fontScale >= 1.3;
}
