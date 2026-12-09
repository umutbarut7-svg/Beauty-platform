import { hasAsciiControlCharacters } from "../control-characters.js";
export type BeautyPreferenceCard = {
  category: string;
  traitType: string;
  value: string;
  certainty: "POSSIBLE" | "SUPPORTED";
  confidence: number;
};
export type BeautyContextView = {
  state: "available" | "insufficient" | "unavailable";
  preferences: BeautyPreferenceCard[];
};
function record(value: unknown): Record<string, unknown> | null {
  return value !== null && typeof value === "object" && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : null;
}
function token(value: unknown): value is string {
  return typeof value === "string" && /^[A-Za-z0-9_ -]{1,80}$/.test(value);
}
export function beautyContextView(value: unknown): BeautyContextView {
  const context = record(value);
  if (!context) return { state: "unavailable", preferences: [] };
  if (context.status === "INSUFFICIENT_EVIDENCE")
    return { state: "insufficient", preferences: [] };
  if (context.status !== "AVAILABLE" || !Array.isArray(context.preferences))
    return { state: "unavailable", preferences: [] };
  const preferences: BeautyPreferenceCard[] = [];
  for (const item of context.preferences.slice(0, 12)) {
    const row = record(item);
    if (
      !row ||
      !token(row.category) ||
      !token(row.traitType) ||
      typeof row.value !== "string" ||
      !row.value.trim() ||
      row.value.length > 160 ||
      hasAsciiControlCharacters(row.value) ||
      (row.certainty !== "POSSIBLE" && row.certainty !== "SUPPORTED") ||
      typeof row.confidence !== "number" ||
      !Number.isFinite(row.confidence) ||
      row.confidence < 0.35 ||
      row.confidence > 1
    )
      continue;
    preferences.push({
      category: row.category,
      traitType: row.traitType,
      value: row.value,
      certainty: row.certainty,
      confidence: row.confidence,
    });
  }
  return {
    state: preferences.length ? "available" : "insufficient",
    preferences,
  };
}
// SUPPORTED means evidence-supported, not independently verified.
// Only use with an authorized, consent-appropriate own-customer response.
// Never interpret these preferences as diagnoses or guaranteed outcomes.
