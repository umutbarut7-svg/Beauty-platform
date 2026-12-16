import type { businessManagement as m } from "@beauty-platform/types";

export type ServiceGroup = {
  key: string;
  title: string;
  categoryId: string | null;
  grouped: boolean;
  rows: m.Service[];
};
export function managementServiceGroups(
  rows: readonly m.Service[],
  query: string,
): ServiceGroup[] {
  const needle = query.trim().toLocaleLowerCase("tr");
  const groups = new Map<string, ServiceGroup>();
  for (const row of rows) {
    if (
      needle &&
      ![
        row.name,
        row.serviceGroup,
        row.subgroup,
        row.series,
        row.modelName,
        row.measure,
      ]
        .filter(Boolean)
        .join(" ")
        .toLocaleLowerCase("tr")
        .includes(needle)
    )
      continue;
    const grouped = !!row.serviceGroup;
    const key = JSON.stringify(
      grouped ? [row.categoryId, row.serviceGroup, row.subgroup] : [row.id],
    );
    const existing = groups.get(key);
    if (existing) existing.rows.push(row);
    else
      groups.set(key, {
        key,
        title: grouped
          ? [row.serviceGroup, row.subgroup].filter(Boolean).join(" · ")
          : row.name,
        categoryId: row.categoryId,
        grouped,
        rows: [row],
      });
  }
  return [...groups.values()];
}
