import { hasAsciiControlCharacters } from "../control-characters.js";
import { socialTouchSummary } from "./social-growth-summary.js";
export type GrowthSummary = {
  since: string;
  until: string;
  metric: "ATTRIBUTION_TOUCHES";
  truncated: boolean;
  sources: { source: string; touches: number }[];
  identifiedSubjectsBySource: { source: string; subjects: string }[];
  identifiedSubjectsTruncated: boolean;
};
export function parseGrowthSummary(input: unknown): GrowthSummary | null {
  if (!input || typeof input !== "object" || Array.isArray(input)) return null;
  const r = input as Record<string, unknown>;
  if (
    r.metric !== "ATTRIBUTION_TOUCHES" ||
    typeof r.since !== "string" ||
    typeof r.until !== "string" ||
    Date.parse(r.until) - Date.parse(r.since) !== 30 * 86400000 ||
    typeof r.truncated !== "boolean" ||
    typeof r.identifiedSubjectsTruncated !== "boolean" ||
    !Array.isArray(r.sources) ||
    socialTouchSummary(r.sources) === null ||
    !Array.isArray(r.identifiedSubjectsBySource) ||
    r.identifiedSubjectsBySource.length > 50
  )
    return null;
  const sources: GrowthSummary["sources"] = [];
  for (const row of r.sources) {
    if (
      typeof row.source !== "string" ||
      row.source.length > 128 ||
      hasAsciiControlCharacters(row.source)
    )
      return null;
    sources.push({ source: row.source, touches: row.touches });
  }
  const subjects: GrowthSummary["identifiedSubjectsBySource"] = [];
  const seen = new Set<string>();
  for (const item of r.identifiedSubjectsBySource) {
    if (!item || typeof item !== "object" || Array.isArray(item)) return null;
    const row = item as Record<string, unknown>;
    if (
      typeof row.source !== "string" ||
      row.source.length > 128 ||
      hasAsciiControlCharacters(row.source) ||
      seen.has(row.source) ||
      typeof row.subjects !== "string" ||
      !/^(0|[1-9][0-9]{0,18})$/.test(row.subjects)
    )
      return null;
    seen.add(row.source);
    subjects.push({ source: row.source, subjects: row.subjects });
  }
  return {
    metric: "ATTRIBUTION_TOUCHES",
    since: r.since,
    until: r.until,
    truncated: r.truncated,
    sources,
    identifiedSubjectsBySource: subjects,
    identifiedSubjectsTruncated: r.identifiedSubjectsTruncated,
  };
}
