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
  nail: ["manikür", "pedikür", "nail art", "kalıcı oje", "tırnak bakımı"],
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
            : area === "skin"
              ? ["cilt", "cilt bakimi", "yuz bakimi", "guzellik salonu"]
              : [
                  "tirnak",
                  "tirnak bakimi",
                  "el ve ayak bakimi",
                  "guzellik salonu",
                  "nail art",
                ];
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

// User-selected catalogue goals. No photos, personal notes or profile attributes.
const goals = {
  hair: {
    label: "Saç bakımı",
    groups: ["guzellik", "beauty"],
    parents: [
      "sac",
      "sac bakimi",
      "kuafor",
      "kadin kuaforu",
      "erkek berberi",
      "sac tasarimi",
      "renklendirme",
      "sac kaynak",
    ],
    names: terms.hair,
  },
  skin: {
    label: "Cilt bakımı",
    groups: ["guzellik", "beauty"],
    parents: ["cilt", "cilt bakimi", "yuz bakimi", "guzellik salonu"],
    names: ["Cilt bakımı", "Yüz bakımı", "Nem bakımı"],
  },
  beauty: {
    label: "Güzellik ve kişisel bakım",
    groups: ["guzellik", "beauty"],
    parents: ["makyaj", "guzellik salonu", "kas ve kirpik", "kisisel bakim"],
    names: ["Makyaj", "Gelin makyajı", "Kaş tasarımı"],
  },
  nails: {
    label: "Tırnak bakımı",
    groups: ["guzellik", "beauty"],
    parents: [
      "tirnak",
      "tirnak bakimi",
      "el ve ayak bakimi",
      "guzellik salonu",
      "nail art",
    ],
    names: ["Manikür", "Pedikür", "Nail art", "Kalıcı oje"],
  },
  fitness: {
    label: "Spor",
    groups: ["spor", "fitness"],
    parents: ["pilates", "yoga", "fitness", "spor", "grup dersleri"],
    names: [
      "Pilates",
      "Reformer pilates",
      "Mat pilates",
      "Yoga",
      "Hatha yoga",
      "Fitness",
      "Grup dersi",
    ],
  },
  wellness: {
    label: "Wellness",
    groups: ["wellness", "spor", "fitness", "guzellik", "beauty"],
    parents: ["wellness", "spa", "meditasyon", "yoga", "rahatlama"],
    names: ["Meditasyon", "Yoga", "Spa", "Rahatlama masajı"],
  },
  // Medical authorization cannot be inferred from a business badge, service
  // name or a business-verified credential. Keep clinical matching closed.
  health: {
    label: "Sağlık danışmanlığı",
    groups: [],
    parents: [],
    names: [],
  },
  consultation: {
    label: "Estetik görüşme",
    groups: ["guzellik", "beauty", "estetik"],
    parents: ["estetik", "estetik danismanlik", "guzellik salonu"],
    names: [
      "Estetik danışmanlık",
      "Estetik ön görüşme",
      "Estetik danışmanlığı",
    ],
  },
} as const;
export type Goal = keyof typeof goals;
export const goalLabels = Object.entries(goals).map(([id, value]) => ({
  id: id as Goal,
  label: value.label,
}));
export function publishedOptions(raw: unknown, goal: Goal) {
  if (goal === "health") return [];
  const rules = goals[goal];
  const groups = discoveryCategories.parseDiscoveryCategories(raw);
  const counts = new Map<string, number>();
  const groupCounts = new Map<string, number>();
  const parentCounts = new Map<string, number>();
  for (const group of groups) {
    groupCounts.set(group.id, (groupCounts.get(group.id) ?? 0) + 1);
    for (const item of group.subcategories)
      parentCounts.set(item.id, (parentCounts.get(item.id) ?? 0) + 1);
    for (const item of group.serviceTypes)
      counts.set(item.id, (counts.get(item.id) ?? 0) + 1);
  }
  return groups.flatMap((group) => {
    if (
      groupCounts.get(group.id) !== 1 ||
      !rules.groups.some((g) => g === normalize(group.name))
    )
      return [];
    const ids = new Set(
      group.serviceTypes
        .filter((item) => {
          if (
            counts.get(item.id) !== 1 ||
            !rules.names.some((n) => normalize(n) === normalize(item.name))
          )
            return false;
          const parent = group.subcategories.find(
            (p) => p.id === item.subcategoryId,
          );
          return (
            !!parent &&
            parentCounts.get(parent.id) === 1 &&
            rules.parents.some((name) => name === normalize(parent.name))
          );
        })
        .map((t) => t.id),
    );
    return discoveryCategories
      .categoryOptions(group, "")
      .filter((item) => item.field === "serviceTypeId" && ids.has(item.id));
  });
}
