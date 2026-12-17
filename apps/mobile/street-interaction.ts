type Place = { businessId: string; name: string };
type Marker<T extends Place> = { row: T; left: number; top: number };

// Anchor each group at a real point, preferring the selected location. Never
// replace the actual coordinates used for navigation with the group position.
export function streetGroups<T extends Place>(
  points: Marker<T>[],
  selected: string,
) {
  const groups: (Marker<T> & { choices: T[] })[] = [];
  const seen = new Set<string>();
  for (const marker of [
    ...points.filter((p) => p.row.businessId === selected),
    ...points.filter((p) => p.row.businessId !== selected),
  ]) {
    const { row, left, top } = marker;
    if (seen.has(row.businessId)) continue;
    seen.add(row.businessId);
    const group = groups.find(
      (g) => Math.abs(left - g.left) < 44 && Math.abs(top - g.top) < 44,
    );
    if (group) group.choices.push(row);
    else groups.push({ ...marker, choices: [row] });
  }
  return groups;
}

// A silent image request must not keep the street view waiting forever.
// Each viewport owns a single deadline, independent of partial tile arrivals.
export function streetDeadline(fail: () => void) {
  const timer = setTimeout(fail, 15000);
  return () => clearTimeout(timer);
}
