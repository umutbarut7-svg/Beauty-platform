import { bookingDateError, todayIso } from "./presentation";
export type Area = "hair" | "skin" | "nail";
export type Selection = Area | "both" | "hair-nail" | "skin-nail" | "all";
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
export const areas = ["hair", "skin", "nail"] as const;
const selections: Record<Selection, readonly Area[]> = {
  hair: ["hair"],
  skin: ["skin"],
  nail: ["nail"],
  both: ["hair", "skin"],
  "hair-nail": ["hair", "nail"],
  "skin-nail": ["skin", "nail"],
  all: areas,
};
export function included(choice: Selection, area: Area) {
  return selections[choice].includes(area);
}
export function toggleArea(choice: Selection, area: Area): Selection {
  const selected = areas.filter((key) =>
    key === area ? !included(choice, key) : included(choice, key),
  );
  if (!selected.length) return choice;
  return (
    (Object.keys(selections) as Selection[]).find(
      (key) =>
        selections[key].length === selected.length &&
        selected.every((a) => included(key, a)),
    ) ?? choice
  );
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
  if (!/^20\d{2}-/.test(draft.date)) return "2000–2099 arasında bir tarih seç.";
  return bookingDateError(draft.date, today);
}
// A missed recurring check-in must not disappear from the calendar the next
// day. Offer only the latest scheduled day before today, not an invented
// historical step or an unbounded list of overdue appointments.
export function previousCareDates(
  plans: Plans,
  choice: Selection,
  today: string,
) {
  if (bookingDateError(today, "2000-01-01")) return [];
  const yesterday = new Date(today + "T12:00:00Z");
  yesterday.setUTCDate(yesterday.getUTCDate() - 1);
  return areas
    .flatMap((area) => {
      const entry = plans[area];
      if (
        !included(choice, area) ||
        !entry?.revision ||
        !entry.interval ||
        planError(entry, "2000-01-01") ||
        entry.date >= today
      )
        return [];
      const origin = new Date(entry.date + "T12:00:00Z");
      let date: string;
      if (entry.interval === -1) {
        const occurrence = (monthOffset: number) => {
          const last = new Date(
            Date.UTC(
              yesterday.getUTCFullYear(),
              yesterday.getUTCMonth() + monthOffset + 1,
              0,
              12,
            ),
          );
          last.setUTCDate(Math.min(last.getUTCDate(), origin.getUTCDate()));
          return last;
        };
        const candidate = occurrence(0);
        date = (candidate > yesterday ? occurrence(-1) : candidate)
          .toISOString()
          .slice(0, 10);
      } else {
        const count = Math.floor(
          (yesterday.getTime() - origin.getTime()) /
            (86400000 * entry.interval),
        );
        date = new Date(origin.getTime() + count * entry.interval * 86400000)
          .toISOString()
          .slice(0, 10);
      }
      if (date < entry.date || entry.completed?.includes(date)) return [];
      return [{ area, date }];
    })
    .sort((a, b) => a.date.localeCompare(b.date));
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

// The temporary store must never receive a server row, even from a different area.
export function sessionChange(temporary: Plans, area: Area, next?: Plan) {
  const result: Plans = {};
  for (const key of areas) {
    const item = key === area ? next : temporary[key];
    if (!item || item.revision) continue;
    const { goal, step, date, interval, remind } = item;
    result[key] = { goal, step, date, interval, remind };
  }
  return result;
}

export function careHistory(saved: Plans, choice: Selection, today: string) {
  return areas
    .flatMap((area) => {
      const entry = saved[area];
      if (
        !included(choice, area) ||
        !entry?.revision ||
        !Array.isArray(entry.completed)
      )
        return [];
      return Array.from(new Set(entry.completed))
        .filter(
          (date) =>
            typeof date === "string" &&
            date <= today &&
            !bookingDateError(date, "0001-01-01"),
        )
        .map((date) => ({ area, date }));
    })
    .sort((a, b) => b.date.localeCompare(a.date));
}
