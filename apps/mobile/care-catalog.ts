import { discoveryCategories } from "@beauty-platform/types";
import type { Area } from "./care-plan";

function normalize(value: string) {
  return value
    .toLocaleLowerCase("tr-TR")
    .normalize("NFKD")
    .replace(/\p{M}/gu, "")
    .replace(/ı/g, "i")
    .replace(/[^a-z0-9]+/g, " ")
    .trim();
}
// Closed list of literal non-clinical requests. Never interpret a concern,
// a photo, a diagnosis or a negative preference as a request for treatment.
const terms: Record<Area, string[]> = {
  hair: [
    "saç kesimi",
    "saç bakımı",
    "dip boya",
    "balyaj",
    "ombre",
    "sombre",
    "facelight",
    "fön",
    "topuz",
    "mikro kaynak",
    "bant kaynak",
    "hayalet kaynak",
    "V-Light kaynak",
  ],
  skin: ["cilt bakımı", "yüz bakımı", "nem bakımı"],
};
export function planCategories(raw: unknown, area: Area, goal: string) {
  const requested = normalize(goal);
  const empty: discoveryCategories.DiscoveryCategoryFilter[] = [];
  if (!terms[area].some((t) => normalize(t) === requested)) return empty;
  const groups = discoveryCategories.parseDiscoveryCategories(raw);
  const hits = groups.flatMap((group) => {
    if (!["guzellik", "beauty"].includes(normalize(group.name))) return [];
    const types = group.serviceTypes.filter((item) => {
      const parent = group.subcategories.find(
        (x) => x.id === item.subcategoryId,
      );
      if (parent) {
        const label = normalize(parent.name);
        const allowed =
          area === "hair"
            ? [
                "sac",
                "sac bakimi",
                "kuafor",
                "kadin kuaforu",
                "erkek berberi",
                "sac tasarimi",
                "renklendirme",
                "sac kaynak",
              ]
            : ["cilt", "cilt bakimi", "yuz bakimi", "guzellik salonu"];
        if (!allowed.includes(label)) return false;
      }
      return normalize(item.name) === requested;
    });
    return discoveryCategories
      .categoryOptions(group, "")
      .filter((x) =>
        x.field === "serviceTypeId"
          ? types.some((t) => t.id === x.id)
          : normalize(x.label) === requested,
      );
  });
  const exact = hits.filter((x) => x.field === "serviceTypeId");
  const candidates = exact.length ? exact : hits;
  return candidates.filter(
    (x) => candidates.filter((y) => x.id === y.id).length === 1,
  );
}
