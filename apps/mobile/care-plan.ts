import { bookingDateError, todayIso } from "./presentation";
export type Area = "hair" | "skin";
export type Selection = Area | "both";
export type Plan = {
  goal: string;
  step: string;
  date: string;
  interval: -1 | 0 | 1 | 7 | 14 | 28;
  revision?: string;
  remind?: boolean;
  completed?: string[];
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
  if (![-1, 0, 1, 7, 14, 28].includes(draft.interval)) return "Sıklığı seç.";
  return bookingDateError(draft.date, today);
}
// Expand civil days in UTC to avoid DST or time-zone changes shifting a follow-up.
export function careDates(
  plans: Plans,
  choice: Selection,
  from = "0001-01-01",
) {
  return areas
    .flatMap((area) => {
      const entry = plans[area];
      if (!entry || !included(choice, area) || planError(entry, "0001-01-01"))
        return [];
      const start = Date.parse(entry.date + "T12:00:00Z");
      const origin = new Date(start);
      const after = new Date(from + "T12:00:00Z");
      const monthOffset =
        (after.getUTCFullYear() - origin.getUTCFullYear()) * 12 +
        after.getUTCMonth() -
        origin.getUTCMonth();
      const first = Math.max(
        0,
        entry.interval === -1
          ? monthOffset
          : entry.interval
            ? Math.ceil((after.getTime() - start) / 86400000 / entry.interval)
            : 0,
      );
      const occurrence = (index: number) => {
        if (entry.interval !== -1)
          return new Date(start + 86400000 * index * entry.interval);
        const last = new Date(
          Date.UTC(
            origin.getUTCFullYear(),
            origin.getUTCMonth() + index + 1,
            0,
            12,
          ),
        );
        last.setUTCDate(Math.min(origin.getUTCDate(), last.getUTCDate()));
        return last;
      };
      return Array.from({ length: entry.interval ? 4 : 1 }, (_, i) => ({
        area,
        step: entry.step,
        date: occurrence(first + i)
          .toISOString()
          .split("T")[0]!,
      }))
        .filter(
          (x) => x.date.length === 10 && (!entry.interval || x.date >= from),
        )
        .slice(0, 3);
    })
    .sort((a, b) => a.date.localeCompare(b.date));
}
