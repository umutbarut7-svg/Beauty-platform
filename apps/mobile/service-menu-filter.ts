import type { MvpCatalog } from "@beauty-platform/types";

type Service = MvpCatalog["services"][number];

// Only published catalogue fields; no generated categories or assessment of
// suitability. Search is local presentation, never a new booking authority.
export function serviceFamilies(services: readonly Service[]): string[] {
  return [
    ...new Set(
      services.flatMap((item) =>
        item.serviceGroup ? [item.serviceGroup] : [],
      ),
    ),
  ];
}

function normalize(value: string) {
  return value
    .toLocaleLowerCase("tr-TR")
    .normalize("NFKD")
    .replace(/\p{M}/gu, "")
    .replace(/ı/g, "i");
}

export function menuServices(
  services: readonly Service[],
  family: string,
  query: string,
): Service[] {
  const activeFamily = serviceFamilies(services).includes(family) ? family : "";
  const tokens = normalize(query.trim()).split(/\s+/).filter(Boolean);
  return services.filter((item) => {
    if (activeFamily && item.serviceGroup !== activeFamily) return false;
    const text = normalize(
      [
        item.name,
        item.serviceGroup,
        item.subgroup,
        item.series,
        item.modelName,
        item.measure,
      ]
        .filter(Boolean)
        .join(" "),
    );
    return tokens.every((token) => text.includes(token));
  });
}
