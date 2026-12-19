import type { MvpApiClient } from "./mvp-client.js";
import type { VisualCareSuggestion } from "./visual-self-analysis.js";
import { bookingDateError, todayIso } from "./calendar-date.js";
export type Area = "hair" | "skin" | "nail";
export type Selection = Area | "both" | "hair-nail" | "skin-nail" | "all";
export type Plan = {
  goal: string;
  step: string;
  date: string;
  interval: -1 | 0 | 1 | 7 | 14 | 28;
  revision?: string;
  notice?: string;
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

type Api = Pick<MvpApiClient, "request">;
const path = "/mvp/v1/private-care";
export const CARE_NOTICE = "care-v1";
export const validCareConsent = (plan?: Plan) =>
  !!plan?.revision && plan.notice === CARE_NOTICE;
const revision = (value: unknown): value is string =>
  typeof value === "string" &&
  /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(
    value,
  );
const invalid = () => new Error("Kişisel bakım takvimi doğrulanamadı.");
export function parseCarePlans(raw: unknown): Plans {
  if (!Array.isArray(raw) || raw.length > areas.length) throw invalid();
  const plans: Plans = {};
  for (const row of raw) {
    if (
      !row ||
      !areas.includes(row.area) ||
      plans[row.area as Area] ||
      !revision(row.revision) ||
      typeof row.goal !== "string" ||
      typeof row.step !== "string" ||
      typeof row.date !== "string" ||
      typeof row.remind !== "boolean" ||
      (row.notice !== undefined &&
        (typeof row.notice !== "string" || row.notice.length > 100)) ||
      !Array.isArray(row.completed) ||
      row.completed.length > 366 ||
      row.completed.some(
        (day: unknown) =>
          typeof day !== "string" ||
          !/^20\d{2}-/.test(day) ||
          bookingDateError(day, "2000-01-01"),
      ) ||
      new Set(row.completed).size !== row.completed.length ||
      planError(row, "2000-01-01")
    )
      throw invalid();
    const { goal, step, date, interval, remind, completed, notice } = row;
    plans[row.area as Area] = {
      goal,
      step,
      date,
      interval,
      remind,
      completed,
      notice,
      revision: row.revision,
    };
  }
  return plans;
}
export async function readCarePlans(api: Api) {
  return parseCarePlans(await api.request(path));
}
export async function saveCarePlan(
  api: Api,
  area: Area,
  previous: Plan | undefined,
  next: Plan,
  accepted: boolean,
  today = todayIso(),
  source?: VisualCareSuggestion,
) {
  if (
    !areas.includes(area) ||
    (source &&
      (source.area.toLowerCase() !== area ||
        !source.step.trim() ||
        source.step.length > 220 ||
        !/^[A-Za-z0-9_-]{1,64}$/.test(source.sessionId) ||
        !Number.isInteger(source.attempts) ||
        source.attempts < 1 ||
        source.attempts > 3 ||
        !(Date.parse(source.expiresAt) > Date.now()))) ||
    (previous && !revision(previous.revision)) ||
    (!validCareConsent(previous) && !accepted) ||
    planError(next, previous?.date === next.date ? next.date : today)
  )
    throw invalid();
  const data = {
    goal: next.goal.trim(),
    step: next.step.trim(),
    date: next.date,
    interval: next.interval,
    remind: !!next.remind,
  };
  const plans = parseCarePlans(
    await api.request(path + "/save", "POST", {
      area,
      revision: previous?.revision ?? null,
      ...data,
      accepted: true,
      notice: CARE_NOTICE,
      ...(source
        ? {
            source: {
              area: source.area,
              sessionId: source.sessionId,
              attempts: source.attempts,
              expiresAt: source.expiresAt,
              step: source.step,
            },
          }
        : {}),
    }),
  );
  const row = plans[area];
  if (
    !validCareConsent(row) ||
    row?.revision === previous?.revision ||
    Object.entries(data).some(([k, v]) => row?.[k as keyof Plan] !== v)
  )
    throw invalid();
  return plans;
}
function scheduledCareDay(plan: Plan, day: string) {
  if (day < plan.date) return false;
  if (plan.interval === 0) return day === plan.date;
  const d = new Date(day + "T12:00:00Z"),
    start = new Date(plan.date + "T12:00:00Z");
  if (plan.interval > 0)
    return (d.getTime() - start.getTime()) % (plan.interval * 86400000) === 0;
  const last = new Date(
    Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + 1, 0),
  ).getUTCDate();
  return d.getUTCDate() === Math.min(last, start.getUTCDate());
}
export async function changeCareCompletion(
  api: Api,
  area: Area,
  previous: Plan,
  day: string,
  done: boolean,
  today = todayIso(),
) {
  if (
    !areas.includes(area) ||
    !revision(previous.revision) ||
    !/^20\d{2}-/.test(day) ||
    bookingDateError(day, "2000-01-01") ||
    day > today ||
    (done
      ? previous.completed?.includes(day) || !scheduledCareDay(previous, day)
      : !previous.completed?.includes(day))
  )
    throw invalid();
  const plans = parseCarePlans(
    await api.request(path + "/progress", "POST", {
      area,
      revision: previous.revision,
      day,
      done,
    }),
  );
  const row = plans[area];
  if (
    !row ||
    row.revision === previous.revision ||
    row.completed?.includes(day) !== done ||
    row.goal !== previous.goal ||
    row.step !== previous.step ||
    row.date !== previous.date ||
    row.interval !== previous.interval ||
    row.remind !== previous.remind
  )
    throw invalid();
  return plans;
}
export async function removeCarePlan(api: Api, area: Area, previous: Plan) {
  if (!areas.includes(area) || !revision(previous.revision)) throw invalid();
  const plans = parseCarePlans(
    await api.request(path + "/remove", "POST", {
      area,
      revision: previous.revision,
    }),
  );
  if (plans[area]) throw invalid();
  return plans;
}
