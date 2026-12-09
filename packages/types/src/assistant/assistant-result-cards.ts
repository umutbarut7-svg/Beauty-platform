// Explicit allowlist for business intelligence result cards. Unknown payloads fail closed.
export type BusinessResultCard = {
  kind: "insight" | "opportunity" | "recommendation";
  category: string;
  confidence: number;
  observedAt: string;
};
export function businessResultCards(value: unknown): BusinessResultCard[] {
  if (!Array.isArray(value)) return [];
  const cards: BusinessResultCard[] = [];
  for (const item of value.slice(0, 50)) {
    if (!item || typeof item !== "object" || Array.isArray(item)) continue;
    const row = item as Record<string, unknown>;
    const keys = [
      "insightType",
      "opportunityType",
      "recommendationType",
    ] as const;
    const present = keys.filter((key) => typeof row[key] === "string");
    if (present.length !== 1) continue;
    const key = present[0]!;
    const category = row[key] as string;
    if (!/^[A-Z][A-Z0-9_]{0,79}$/.test(category)) continue;
    const raw = row.confidence;
    if (
      typeof raw !== "number" &&
      (typeof raw !== "string" || !/^(?:0(?:\.\d+)?|1(?:\.0+)?)$/.test(raw))
    )
      continue;
    const confidence = Number(raw);
    if (!Number.isFinite(confidence) || confidence < 0 || confidence > 1)
      continue;
    if (
      typeof row.observedAt !== "string" ||
      !Number.isFinite(Date.parse(row.observedAt))
    )
      continue;
    cards.push({
      kind:
        key === "insightType"
          ? "insight"
          : key === "opportunityType"
            ? "opportunity"
            : "recommendation",
      category,
      confidence,
      observedAt: row.observedAt,
    });
  }
  return cards;
}
// No raw evidence, tenant identifiers, impact ranges or constraints are displayed.
// Confidence is not a probability of business success.
