import type { VisualArea } from "./mvp-visual.js";

// Closed, photo-visible cosmetic vocabulary. These codes are qualitative
// observations, not clinical measurements, similarity scores or diagnoses.
export const VISUAL_FINDING_SCHEMA = "ORZELL_COSMETIC_FINDINGS_V2" as const;
const unknown = { UNKNOWN: "Fotoğraftan değerlendirilemedi" } as const;
const occurrence = {
  VISIBLE: "Görünür",
  NOT_EVIDENT: "Bu fotoğrafta belirgin değil",
  ...unknown,
} as const;
export const VISUAL_FINDING_FIELDS = {
  HAIR: {
    structure: {
      label: "Saç yapısının görünümü",
      values: {
        STRAIGHT: "Düz görünüm",
        WAVY: "Dalgalı görünüm",
        CURLY: "Kıvırcık görünüm",
        COILY: "Sık kıvırcık görünüm",
        MIXED: "Karışık görünüm",
        ...unknown,
      },
    },
    dryness: { label: "Kuru görünümlü alanlar", values: occurrence },
    splitEnds: { label: "Kırık uç görünümü", values: occurrence },
    surfaceDamage: { label: "Yıpranmış yüzey görünümü", values: occurrence },
    colorVariation: { label: "Renk farklılıkları", values: occurrence },
    shine: {
      label: "Görünür parlaklık",
      values: {
        SHINY: "Parlak görünüm",
        MATTE: "Mat görünüm",
        MIXED: "Değişken görünüm",
        ...unknown,
      },
    },
    scalp: { label: "Saç derisinde görünür pullanma", values: occurrence },
  },
  SKIN: {
    dryAppearance: { label: "Kuruluk görünümü", values: occurrence },
    blemishAppearance: {
      label: "Sivilce benzeri görünür noktalar",
      values: occurrence,
    },
    visiblePores: { label: "Gözenek görünümü", values: occurrence },
    unevenAppearance: {
      label: "Leke ve ton farklılığı görünümü",
      values: occurrence,
    },
    surfaceTexture: {
      label: "Doku görünümü",
      values: {
        SMOOTH_LOOKING: "Daha pürüzsüz görünüm",
        UNEVEN_LOOKING: "Düzensiz yüzey görünümü",
        MIXED: "Değişken görünüm",
        ...unknown,
      },
    },
    shine: {
      label: "Görünür parlaklık",
      values: {
        SHINY: "Parlak görünüm",
        MATTE: "Mat görünüm",
        MIXED: "Değişken görünüm",
        ...unknown,
      },
    },
    fineLines: { label: "İnce çizgi görünümü", values: occurrence },
  },
  NAIL: {
    shape: {
      label: "Görünür tırnak şekli",
      values: {
        ROUND: "Yuvarlak",
        OVAL: "Oval",
        SQUARE: "Kare",
        ALMOND: "Badem",
        MIXED: "Karışık görünüm",
        ...unknown,
      },
    },
    splits: { label: "Çatlama / kırık görünümü", values: occurrence },
    surface: { label: "Yüzey çizgileri ve düzensizlik", values: occurrence },
    colorVariation: { label: "Görünür renk farklılığı", values: occurrence },
    cuticle: { label: "Kütikülde kuruluk görünümü", values: occurrence },
    polish: { label: "Görünür oje veya kaplama", values: occurrence },
  },
} as const;

type FindingField = { label: string; values: Record<string, string> };
export function visualFindingFields(
  area: VisualArea,
): Record<string, FindingField> {
  return VISUAL_FINDING_FIELDS[area];
}
export type VisualFindings = {
  schema: typeof VISUAL_FINDING_SCHEMA;
  area: VisualArea;
  values: Record<string, string>;
};
export function readVisualFindings(
  raw: unknown,
  expectedArea: unknown,
  status: "PLAN" | "NEEDS_INFORMATION",
): VisualFindings | null {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return null;
  const value = raw as VisualFindings;
  if (
    Object.keys(value).sort().join() !== "area,schema,values" ||
    value.schema !== VISUAL_FINDING_SCHEMA ||
    value.area !== expectedArea ||
    !value.values ||
    typeof value.values !== "object" ||
    Array.isArray(value.values) ||
    (expectedArea !== "HAIR" &&
      expectedArea !== "SKIN" &&
      expectedArea !== "NAIL")
  )
    return null;
  const fields = visualFindingFields(expectedArea);
  const keys = Object.keys(fields);
  if (Object.keys(value.values).sort().join() !== [...keys].sort().join())
    return null;
  if (
    !keys.every(
      (key) =>
        typeof value.values[key] === "string" &&
        Object.hasOwn(fields[key]!.values, value.values[key]!),
    )
  )
    return null;
  const assessed = keys.filter((key) => value.values[key] !== "UNKNOWN").length;
  if (status === "PLAN" ? assessed === 0 : assessed !== 0) return null;
  return value;
}

// Guard explicit appearance measurement claims in prose as well as the closed
// structured fields. Ordinary care durations and shade names are not scores.
export function hasUnverifiedVisualMetric(text: string) {
  const value = text.normalize("NFKC").toLocaleLowerCase("tr-TR");
  return /(?:[%٪]\s*\d|\d(?:[.,]\d+)?\s*[%٪]|(?:yüzde|percent|percentage)\s*\d|\d(?:[.,]\d+)?\s*(?:puan|points?|skor|score)\b|(?:puan(?:ı)?|skor(?:u)?|score|benzerlik(?: oranı)?|similarity|nem oranı|hydration)\s*[:=]?\s*\d|\b\d+(?:[.,]\d+)?\s*\/\s*(?:10|100)\b)/u.test(
    value,
  );
}
