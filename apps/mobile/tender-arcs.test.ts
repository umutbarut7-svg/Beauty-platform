import { expect, it } from "vitest";
import { tenderArcs } from "./tender-arcs";
it("splits large shares at half a turn without dropping unknown tender", () => {
  const arcs = tenderArcs([
    { method: "POS", share: 0.625 },
    { method: null, share: 0.375 },
  ]);
  expect(arcs.map((x) => [x.start, x.span])).toEqual([
    [0, 180],
    [180, 45],
    [225, 135],
  ]);
  expect(arcs.at(-1)?.method).toBeNull();
});
it("never draws an empty, corrupt or incomplete distribution", () => {
  for (const share of [0, 0.7, Infinity, NaN, -1])
    expect(tenderArcs([{ method: null, share }])).toEqual([]);
});
