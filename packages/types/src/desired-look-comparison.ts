import type { VisualArea } from "./mvp-visual.js";
import {
  readVisualFindings,
  VISUAL_FINDING_SCHEMA,
  visualFindingFields,
} from "./visual-findings.js";

export const DESIRED_LOOK_COMPARISON_NOTICE =
  "Bu danışmanlıkta kendi analiz fotoğrafımın ve seçtiğim hedef fotoğrafının yalnızca görünür kozmetik özelliklerinin karşılaştırılması için onaylı görsel AI sağlayıcısına iletilmesine izin veriyorum. Sonuç benzerlik yüzdesi, tıbbi uygunluk veya işlem sonucu garantisi değildir.";
export const DESIRED_LOOK_COMPARISON_SCHEMA = "ORZELL_DESIRED_LOOK_V1" as const;
export type DesiredLookDifference =
  "SAME_VISIBLE_CATEGORY" | "DIFFERENT_VISIBLE_CATEGORY" | "NOT_ASSESSABLE";
export type DesiredLookComparison = {
  schema: typeof DESIRED_LOOK_COMPARISON_SCHEMA;
  area: VisualArea;
  status: "NEEDS_INFORMATION" | "CONSULTATION";
  items: Array<{
    feature: string;
    current: string;
    target: string;
    difference: DesiredLookDifference;
  }>;
};

// Derive only equality of the closed, qualitative visual categories. There is
// no similarity percentage, identity comparison or prediction of a procedure.
export function deriveDesiredLookComparison(
  area: VisualArea,
  raw: unknown,
): DesiredLookComparison | null {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return null;
  const p = raw as { area?: unknown; current?: unknown; target?: unknown };
  if (
    Object.keys(p).sort().join() !== "area,current,target" ||
    p.area !== area ||
    !["HAIR", "SKIN", "NAIL"].includes(area)
  )
    return null;
  const read = (value: unknown) => {
    if (!value || typeof value !== "object" || Array.isArray(value))
      return null;
    return readVisualFindings(
      { schema: VISUAL_FINDING_SCHEMA, area, values: value },
      area,
      Object.values(value).every((code) => code === "UNKNOWN")
        ? "NEEDS_INFORMATION"
        : "PLAN",
    );
  };
  const current = read(p.current),
    target = read(p.target);
  if (!current || !target) return null;
  const items = Object.keys(visualFindingFields(area)).map((feature) => {
    const from = current.values[feature]!,
      to = target.values[feature]!;
    const difference: DesiredLookDifference =
      from === "UNKNOWN" || to === "UNKNOWN"
        ? "NOT_ASSESSABLE"
        : from === to
          ? "SAME_VISIBLE_CATEGORY"
          : "DIFFERENT_VISIBLE_CATEGORY";
    return { feature, current: from, target: to, difference };
  });
  return {
    schema: DESIRED_LOOK_COMPARISON_SCHEMA,
    area,
    status: items.some((item) => item.difference !== "NOT_ASSESSABLE")
      ? "CONSULTATION"
      : "NEEDS_INFORMATION",
    items,
  };
}

export function readDesiredLookComparison(
  area: VisualArea,
  raw: unknown,
): DesiredLookComparison | null {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return null;
  const r = raw as DesiredLookComparison;
  if (
    Object.keys(r).sort().join() !== "area,items,schema,status" ||
    r.schema !== DESIRED_LOOK_COMPARISON_SCHEMA ||
    r.area !== area ||
    !Array.isArray(r.items)
  )
    return null;
  const fields = Object.keys(visualFindingFields(area));
  if (
    r.items.length !== fields.length ||
    !r.items.every(
      (row, i) =>
        row &&
        Object.keys(row).sort().join() ===
          "current,difference,feature,target" &&
        row.feature === fields[i],
    )
  )
    return null;
  const derived = deriveDesiredLookComparison(area, {
    area,
    current: Object.fromEntries(r.items.map((x) => [x.feature, x.current])),
    target: Object.fromEntries(r.items.map((x) => [x.feature, x.target])),
  });
  if (
    !derived ||
    derived.status !== r.status ||
    !derived.items.every((x, i) => x.difference === r.items[i]?.difference)
  )
    return null;
  return derived;
}
export interface DesiredLookComparisonCapability {
  area: VisualArea | null;
  available: boolean;
  policy: null | { version: string; notice: string; retentionHours: number };
  reason: "COMPARISON_READY_FOR_AUTHORIZATION" | "PROVIDER_ACCEPTANCE_REQUIRED";
}
export interface DesiredLookComparisonReceipt {
  area: VisualArea;
  sessionId: string;
  targetPhotoId: string;
  attempts: number;
  status:
    | "NOT_REQUESTED"
    | "RUNNING"
    | "READY"
    | "FAILED"
    | "EXPIRED"
    | "POLICY_CHANGED"
    | "REVOKED";
  expiresAt: string;
  comparison: DesiredLookComparison | null;
}
