type CategoryOption = { id: string; name: string };
export type DiscoveryCategory = CategoryOption & {
  subcategories: CategoryOption[];
  serviceTypes: Array<CategoryOption & { subcategoryId: string | null }>;
};
export type DiscoveryCategoryFilter = {
  label: string;
  field: "subcategoryId" | "serviceTypeId";
  id: string;
};

function option(raw: unknown): CategoryOption {
  const row = raw as Partial<CategoryOption> | null;
  if (
    !row ||
    typeof row.id !== "string" ||
    !/^[A-Za-z0-9_-]{1,64}$/.test(row.id) ||
    typeof row.name !== "string" ||
    !row.name.trim() ||
    row.name.length > 200
  )
    throw new Error("Invalid discovery category");
  return { id: row.id, name: row.name.trim() };
}

export function parseDiscoveryCategories(raw: unknown): DiscoveryCategory[] {
  if (!Array.isArray(raw)) throw new Error("Invalid discovery categories");
  return raw.map((item: unknown) => {
    const group = option(item);
    const row = item as {
      subcategories?: unknown;
      serviceTypes?: unknown;
    };
    if (!Array.isArray(row.subcategories) || !Array.isArray(row.serviceTypes))
      throw new Error("Invalid discovery category options");
    const subcategories = row.subcategories.map(option);
    const allowed = new Set(subcategories.map(({ id }) => id));
    const serviceTypes = row.serviceTypes.flatMap<
      DiscoveryCategory["serviceTypes"][number]
    >((entry: unknown) => {
      const serviceType = option(entry);
      const { subcategoryId } = entry as { subcategoryId?: unknown };
      if (subcategoryId === null) return [{ ...serviceType, subcategoryId }];
      return typeof subcategoryId === "string" && allowed.has(subcategoryId)
        ? [{ ...serviceType, subcategoryId }]
        : [];
    });
    return { ...group, subcategories, serviceTypes };
  });
}

export function discoveryQueryParams(
  mode: "service" | "business" | "professional",
  value: string,
  category: DiscoveryCategoryFilter | null,
  cursor?: string,
) {
  const params = new URLSearchParams({ limit: "20" });
  if (value.trim()) params.set(mode, value.trim());
  if (mode === "service" && category) params.set(category.field, category.id);
  if (cursor) params.set("cursor", cursor);
  return params;
}
