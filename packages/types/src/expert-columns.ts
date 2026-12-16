export function expertColumns<
  T extends {
    expertId?: string;
    staffName: string | null;
    startsAt: string;
    id: string;
  },
>(items: readonly T[]) {
  const groups = new Map<string, { id: string; name: string; items: T[] }>();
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
