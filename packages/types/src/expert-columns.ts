import type { AppointmentStatus } from "./index.js";
import { validDay } from "./finance/daily-close.js";

export function expertColumns<
  T extends {
    expertId?: string;
    staffName: string | null;
    startsAt: string;
    id: string;
  },
>(items: readonly T[], roster: readonly { id: string; name: string }[] = []) {
  const groups = new Map<string, { id: string; name: string; items: T[] }>();
  for (const expert of roster) {
    const id = "staff:" + expert.id;
    groups.set(id, { id, name: expert.name, items: [] });
  }
  for (const row of items) {
    const id = row.expertId
      ? "staff:" + row.expertId
      : row.staffName
        ? "legacy:" + row.id
        : "none";
    const group = groups.get(id) ?? {
      id,
      name: row.staffName ?? "Uzman atanmamış",
      items: [] as T[],
    };
    group.items.push(row);
    groups.set(id, group);
  }
  return Array.from(groups.values(), (group) => ({
    ...group,
    items: group.items.sort(
      (a, b) => Date.parse(a.startsAt) - Date.parse(b.startsAt),
    ),
  }));
}

// Use instants for grouping. The same wall time can occur twice on DST days.
export function appointmentTimeline<
  T extends { startsAt: string; endsAt: string; id: string },
>(columns: readonly { id: string; items: readonly T[] }[], timezone: string) {
  const clock = new Intl.DateTimeFormat("tr-TR", {
    hour: "2-digit",
    minute: "2-digit",
    timeZone: timezone,
  });
  const times = new Map<number, Map<number, T[]>>();
  columns.forEach((column, index) => {
    for (const item of column.items) {
      const at = Date.parse(item.startsAt);
      const cells = times.get(at) ?? new Map<number, T[]>();
      const items = cells.get(index) ?? [];
      items.push(item);
      cells.set(index, items);
      times.set(at, cells);
    }
  });
  return [...times]
    .sort(([a], [b]) => a - b)
    .map(([at, cells]) => ({
      at,
      label: clock.format(new Date(at)),
      cells: [...cells].map(([column, items]) => ({ column, items })),
    }));
}
export function visitMinutes(item: { startsAt: string; endsAt: string }) {
  return Math.ceil(
    (Date.parse(item.endsAt) - Date.parse(item.startsAt)) / 60000,
  );
}

// Move a business-local calendar date, not the current instant or 24-hour duration.
export function shiftAgendaDay(day: string, offset: number) {
  if (!validDay(day) || !Number.isSafeInteger(offset))
    throw new Error("Invalid agenda date");
  const date = new Date(day + "T12:00:00Z");
  date.setUTCDate(date.getUTCDate() + offset);
  const shifted = date.toISOString().slice(0, 10);
  if (!validDay(shifted)) throw new Error("Invalid agenda date");
  return shifted;
}

export type AgendaFilter =
  "all" | "upcoming" | "active" | "completed" | "closed";
export const agendaFilters: readonly [AgendaFilter, string][] = [
  ["all", "Tümü"],
  ["upcoming", "Bekleyen"],
  ["active", "İşlemde"],
  ["completed", "Tamamlanan"],
  ["closed", "İptal / gelmedi"],
];

export function agendaStatus(
  status: AppointmentStatus,
): Exclude<AgendaFilter, "all"> {
  switch (status) {
    case "PENDING":
    case "CONFIRMED":
      return "upcoming";
    case "CHECKED_IN":
    case "IN_PROGRESS":
      return "active";
    case "COMPLETED":
      return "completed";
    case "CANCELLED":
    case "NO_SHOW":
      return "closed";
  }
}

export function filterAgenda<T extends { status: AppointmentStatus }>(
  items: readonly T[],
  filter: AgendaFilter,
) {
  return filter === "all"
    ? [...items]
    : items.filter((item) => agendaStatus(item.status) === filter);
}

export function agendaCounts(items: readonly { status: AppointmentStatus }[]) {
  const counts: Record<AgendaFilter, number> = {
    all: items.length,
    upcoming: 0,
    active: 0,
    completed: 0,
    closed: 0,
  };
  for (const item of items) counts[agendaStatus(item.status)]++;
  return counts;
}

// A true elapsed-time scale for a single expert. Use the accessible row view
// for overlapping/short/unusually long visits rather than hide any card.
export function agendaTimeScale<
  T extends { startsAt: string; endsAt: string; id: string },
>(items: readonly T[], timezone: string) {
  if (!items.length) return null;
  const sorted = [...items].sort(
    (a, b) => Date.parse(a.startsAt) - Date.parse(b.startsAt),
  );
  const hour = 3_600_000,
    minute = 60_000;
  const first = Date.parse(sorted[0]!.startsAt);
  const last = Date.parse(sorted.at(-1)!.endsAt);
  const fmt = new Intl.DateTimeFormat("tr-TR", {
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
    timeZone: timezone,
    hourCycle: "h23",
  });
  const parts = fmt.formatToParts(new Date(first));
  const part = (key: string) =>
    Number(parts.find((p) => p.type === key)?.value);
  const start = Math.floor(first / minute) * minute - part("minute") * minute;
  const end = start + Math.ceil((last - start) / hour) * hour;
  if (
    end - start > 25 * hour ||
    sorted.some((item, i) => {
      const a = Date.parse(item.startsAt),
        b = Date.parse(item.endsAt);
      return (
        b - a < 30 * minute || (i > 0 && a < Date.parse(sorted[i - 1]!.endsAt))
      );
    })
  )
    return null;
  const totalMinutes = (end - start) / minute;
  return {
    totalMinutes,
    ticks: Array.from({ length: totalMinutes / 60 + 1 }, (_, i) => ({
      minute: i * 60,
      label: fmt.format(new Date(start + i * hour)).slice(0, 5),
    })),
    visits: sorted.map((item) => ({
      item,
      from: (Date.parse(item.startsAt) - start) / minute,
      duration: (Date.parse(item.endsAt) - Date.parse(item.startsAt)) / minute,
    })),
  };
}
