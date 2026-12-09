export type SkillCard = {
  category: string;
  skillCode: string;
  confidence: number;
  evidenceCount: number;
  verified: boolean;
};
export type SpecializationCard = {
  category: string;
  skillCode: string;
  confidence: number;
};
function record(value: unknown): Record<string, unknown> | null {
  return value !== null && typeof value === "object" && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : null;
}
function token(value: unknown): value is string {
  return typeof value === "string" && /^[A-Za-z0-9_ -]{1,80}$/.test(value);
}
function confidence(value: unknown): value is number {
  return (
    typeof value === "number" &&
    Number.isFinite(value) &&
    value >= 0 &&
    value <= 1
  );
}
export function professionalResultView(value: unknown) {
  const row = record(value);
  const skills: SkillCard[] = [];
  const specializations: SpecializationCard[] = [];
  if (!row || !Array.isArray(row.skills) || !Array.isArray(row.specializations))
    return {
      state: "unavailable" as const,
      skills,
      specializations,
      truncated: false,
    };
  for (const item of row.skills.slice(0, 50)) {
    const s = record(item);
    if (
      !s ||
      !token(s.category) ||
      !token(s.skillCode) ||
      !confidence(s.confidence) ||
      s.confidence < 0.45 ||
      typeof s.evidenceCount !== "number" ||
      !Number.isSafeInteger(s.evidenceCount) ||
      s.evidenceCount < 0 ||
      typeof s.verified !== "boolean"
    )
      continue;
    skills.push({
      category: s.category,
      skillCode: s.skillCode,
      confidence: s.confidence,
      evidenceCount: s.evidenceCount,
      verified: s.verified,
    });
  }
  for (const item of row.specializations.slice(0, 50)) {
    const s = record(item);
    if (
      !s ||
      !token(s.category) ||
      !token(s.skillCode) ||
      !confidence(s.confidence)
    )
      continue;
    specializations.push({
      category: s.category,
      skillCode: s.skillCode,
      confidence: s.confidence,
    });
  }
  return {
    state:
      skills.length || specializations.length
        ? ("available" as const)
        : ("insufficient" as const),
    skills,
    specializations,
    truncated: row.skills.length > 50 || row.specializations.length > 50,
  };
}
// Verified reflects server evidence status, not a license or external accreditation.
// Do not expose professional identifiers or free-text explanations.
// Use only after server-side self-scope authorization.
