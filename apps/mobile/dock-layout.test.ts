import { expect, it } from "vitest";
import { dockLayout } from "./dock-layout";
it("keeps labels at standard size and expands targets at large text sizes", () => {
  expect(dockLayout(430, 932, 1).compact).toBe(false);
  expect(dockLayout(320, 620, 1).compact).toBe(true);
  const large = dockLayout(320, 620, 3);
  expect(large.compact).toBe(true);
  expect(large.tileWidth).toBeGreaterThan(200);
  expect(large.tileWidth).toBeLessThanOrEqual(296);
});
it("leaves room to close the menu in landscape", () => {
  const layout = dockLayout(852, 320, 1);
  expect(layout.compact).toBe(true);
  expect(layout.menuHeight + 54).toBeLessThan(200);
});
