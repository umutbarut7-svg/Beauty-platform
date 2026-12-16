import { bookingDateError, todayIso } from "./presentation";
export type Area = "hair" | "skin";
export type Selection = Area | "both";
export type Plan = {
  goal: string;
  step: string;
  date: string;
  interval: 0 | 1 | 7 | 14 | 28;
};
export type Plans = Partial<Record<Area, Plan>>;
export const areas = ["hair", "skin"] as const;
export function included(choice: Selection, area: Area) {
  return choice === "both" || choice === area;
}
export function planError(draft: Plan, today = todayIso()) {
  if (
    !draft.goal.trim() ||
    draft.goal.length > 120 ||
    !draft.step.trim() ||
    draft.step.length > 220
  )
    return "Hedefini ve bakım adımını yaz.";
  if (![0, 1, 7, 14, 28].includes(draft.interval)) return "Sıklığı seç.";
  return bookingDateError(draft.date, today);
}
// Expand civil days in UTC to avoid DST or time-zone changes shifting a follow-up.
export function careDates(plans: Plans, choice: Selection) {
  return areas
    .flatMap((area) => {
      const entry = plans[area];
      if (!entry || !included(choice, area) || planError(entry, "0001-01-01"))
        return [];
      const start = Date.parse(entry.date + "T12:00:00Z");
      return Array.from({ length: entry.interval ? 3 : 1 }, (_, i) => ({
        area,
        step: entry.step,
        date: new Date(start + 86400000 * i * entry.interval)
          .toISOString()
          .split("T")[0]!,
      })).filter((x) => x.date.length === 10);
    })
    .sort((a, b) => a.date.localeCompare(b.date));
}
