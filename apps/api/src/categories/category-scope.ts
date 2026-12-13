export type CategoryScope = Readonly<{
  businessId: string;
  categoryId: string;
  subcategoryId: string | null;
  serviceTypeId: string | null;
}>;

export type CategoryConfiguration = CategoryScope &
  Readonly<{
    enabled: boolean;
  }>;

// Resolve only server-loaded configurations. Explicit ancestor denial wins.
export function isCategoryEnabled(
  scope: CategoryScope,
  configurations: readonly CategoryConfiguration[],
): boolean {
  if (!scope.businessId || !scope.categoryId) return false;
  const matching = configurations.filter(
    (row) =>
      row.businessId === scope.businessId &&
      row.categoryId === scope.categoryId &&
      (row.subcategoryId === null ||
        row.subcategoryId === scope.subcategoryId) &&
      (row.serviceTypeId === null || row.serviceTypeId === scope.serviceTypeId),
  );
  return matching.length > 0 && matching.every((row) => row.enabled === true);
}

export function isCalendarDate(value: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const date = new Date(value + "T00:00:00Z");
  return (
    Number.isFinite(date.getTime()) && date.toISOString().slice(0, 10) === value
  );
}
