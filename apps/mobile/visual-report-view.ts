import type { MvpVisualSession } from "@beauty-platform/types";

// SKIN is a read-only status until its own provider, policy, quality and cost
// acceptance exists. Never infer permission from the available HAIR capability.
export function skinReadiness(value: unknown): "closed" | "unverified" {
  const row = value as Record<string, unknown> | null;
  return row?.area === "SKIN" &&
    row.available === false &&
    row.policy === null &&
    row.reason === "SKIN_PROVIDER_ACCEPTANCE_REQUIRED"
    ? "closed"
    : "unverified";
}

// The server owns consent and attribution. Reject incomplete or stale responses
// before attempting to render their text, actions or linked photographs.
export function visibleVisualReport(
  session: MvpVisualSession | null,
  now = Date.now(),
) {
  if (
    !session ||
    session.area !== "HAIR" ||
    !session.output ||
    session.provider !== "OPENAI" ||
    typeof session.model !== "string" ||
    !session.model.trim() ||
    !Number.isSafeInteger(session.attempts) ||
    session.attempts < 1 ||
    !(Date.parse(session.expiresAt) > now)
  )
    return null;
  const out = session.output;
  if (
    (session.status !== "PLAN" && session.status !== "NEEDS_INFORMATION") ||
    out.status !== session.status ||
    typeof out.searchQuery !== "string" ||
    out.searchQuery.length > 200
  )
    return null;
  for (const key of [
    "observations",
    "questions",
    "steps",
    "limitations",
  ] as const) {
    const lines = out[key];
    if (
      !Array.isArray(lines) ||
      lines.length > (key === "questions" ? 3 : 8) ||
      lines.some(
        (line) => typeof line !== "string" || !line.trim() || line.length > 500,
      )
    )
      return null;
  }
  if (
    out.status === "PLAN"
      ? !out.steps.length || out.questions.length || !out.searchQuery.trim()
      : !out.questions.length
  )
    return null;
  return out;
}

export type ReportPreview = {
  area: "HAIR" | "SKIN";
  sessionId: string;
  attempts: number;
  expiresAt: string;
  jpeg: string;
};
export function reportPreviewUri(
  session: MvpVisualSession,
  preview: ReportPreview,
  now = Date.now(),
) {
  if (
    !visibleVisualReport(session, now) ||
    preview?.area !== session.area ||
    preview?.sessionId !== session.id ||
    preview.attempts !== session.attempts ||
    !(Date.parse(preview.expiresAt) > now) ||
    Date.parse(preview.expiresAt) > Date.parse(session.expiresAt) ||
    typeof preview.jpeg !== "string" ||
    preview.jpeg.length > 8000000 ||
    preview.jpeg.length % 4 !== 0 ||
    !/^\/9j\/[A-Za-z0-9+/]+={0,2}$/.test(preview.jpeg)
  )
    return null;
  return "data:image/jpeg;base64," + preview.jpeg;
}
