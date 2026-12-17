import { expect, it, vi } from "vitest";
import { streetGroups, streetDeadline } from "./street-interaction";
const pin = (id: string, left: number, top = 50) => ({
  row: { businessId: id, name: id },
  left,
  top,
});
it("makes coincident and overlapping businesses individually reachable without shifting the selected point", () => {
  const pins = [
    pin("a", 50),
    pin("b", 50),
    pin("c", 61),
    pin("d", 105),
    pin("a", 50),
  ];
  const groups = streetGroups(pins, "c");
  expect(groups.map((g) => g.choices.map((x) => x.businessId))).toEqual([
    ["c", "a", "b"],
    ["d"],
  ]);
  expect(groups[0]).toMatchObject({ left: 61, top: 50 });
  expect(pins[0]!.left).toBe(50);
  expect(streetGroups([], "missing")).toEqual([]);
});
it("only fails a live stalled viewport and schedules no automatic retry", () => {
  vi.useFakeTimers();
  try {
    const fail = vi.fn();
    const cancel = streetDeadline(fail);
    vi.advanceTimersByTime(14999);
    cancel();
    streetDeadline(fail);
    vi.advanceTimersByTime(14999);
    expect(fail).not.toHaveBeenCalled();
    vi.advanceTimersByTime(60000);
    expect(fail).toHaveBeenCalledTimes(1);
    expect(vi.getTimerCount()).toBe(0);
  } finally {
    vi.useRealTimers();
  }
});
