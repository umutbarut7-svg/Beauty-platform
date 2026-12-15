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
