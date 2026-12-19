import { expect, it, vi } from "vitest";
import { applyToOpen, edit, issue, read, save } from "./business-week.js";
it("creates a full week from an empty calendar and copies hours only to open days", async () => {
  const request = vi.fn().mockResolvedValueOnce([]);
  const initial = await read({ request }, "b");
  let week = initial;
  for (const i of [0, 2, 3, 4, 5, 6]) week = edit(week, i, { isOpen: true });
  expect(issue(week)).toContain("Pazartesi");
  week = applyToOpen(
    edit(week, 0, { openTime: "09:00", closeTime: "20:00" }),
    0,
  );
  expect(week.hours[1]).toMatchObject({ isOpen: false, openTime: "" });
  expect(week.hours.filter((h) => h.closeTime === "20:00")).toHaveLength(6);
  expect(initial.hours.some((h) => h.isOpen)).toBe(false);
  await expect(save({ request }, "other", week)).rejects.toThrow();
  await expect(
    save({ request }, "b", edit(week, 3, { closeTime: "08:59" })),
  ).rejects.toThrow();
  expect(request).toHaveBeenCalledTimes(1);
  request.mockResolvedValueOnce(
    week.hours.map((h, i) => ({
      ...h,
      id: "day" + i,
      businessId: "b",
      branchId: null,
    })),
  );
  const saved = await save({ request }, "b", week);
  expect(request.mock.calls[1]?.[2].expectedIds).toEqual([]);
  expect(request.mock.calls[1]?.[2].hours[1]).toEqual({
    dayOfWeek: "TUESDAY",
    isOpen: false,
  });
  expect(issue(saved)).toBe("Değişiklik yok.");
});
it("rejects mixed scopes, duplicate days and malformed hours", async () => {
  const row = {
    businessId: "b",
    branchId: null,
    id: "h",
    dayOfWeek: "TUESDAY",
    isOpen: false,
  };
  for (const records of [
    [row, { ...row, id: "d" }],
    [{ ...row, branchId: "branch" }],
    [{ ...row, businessId: "other" }],
    [{ ...row, isOpen: true, openTime: "09:00", closeTime: "25:00" }],
  ]) {
    await expect(
      read({ request: vi.fn().mockResolvedValue(records) }, "b"),
    ).rejects.toThrow();
  }
});
