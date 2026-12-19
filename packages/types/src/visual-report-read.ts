import type { MvpVisualSession, VisualArea } from "./mvp-visual.js";
import {
  readVisualFindings,
  hasUnverifiedVisualMetric,
} from "./visual-findings.js";

// Date.parse can silently roll a nonexistent day into the next month.
// Compare the written calendar date before applying the sender's offset.
export function activeWindow(expiresAt: unknown, now = Date.now()) {
  if (
    typeof expiresAt !== "string" ||
    !/^\d{4}-\d{2}-\d{2}T(?:[01]\d|2[0-3]):[0-5]\d(?::[0-5]\d(?:\.\d{1,9})?)?(?:Z|[+-](?:[01]\d|2[0-3]):[0-5]\d)$/.test(
      expiresAt,
    )
  )
    return false;
  const date = expiresAt.slice(0, 10);
  const day = Date.parse(date + "T00:00:00Z");
  return (
    Number.isFinite(day) &&
    new Date(day).toISOString().slice(0, 10) === date &&
    Date.parse(expiresAt) > now
  );
}

// The server owns consent and attribution. Reject incomplete or stale responses
// before attempting to render their text, actions or linked photographs.
export function visibleVisualReport(
  session: MvpVisualSession | null,
  now = Date.now(),
  expectedArea: VisualArea = "HAIR",
) {
  if (
    !["HAIR", "SKIN", "NAIL"].includes(expectedArea) ||
    !session ||
    session.area !== expectedArea ||
    !session.output ||
    session.provider !== "OPENAI" ||
    typeof session.model !== "string" ||
    !session.model.trim() ||
    !Number.isSafeInteger(session.attempts) ||
    session.attempts < 1 ||
    session.attempts > 3 ||
    !activeWindow(session.expiresAt, now)
  )
    return null;
  const out = session.output;
  if (
    (session.status !== "PLAN" && session.status !== "NEEDS_INFORMATION") ||
    out.status !== session.status ||
    typeof out.searchQuery !== "string" ||
    out.searchQuery.length > 200 ||
    (out.findings !== undefined &&
      !readVisualFindings(out.findings, expectedArea, out.status))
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
  if ([...out.observations, ...out.limitations].some(hasUnverifiedVisualMetric))
    return null;
  if (
    out.status === "PLAN"
      ? !out.steps.length || out.questions.length || !out.searchQuery.trim()
      : !out.questions.length ||
        out.steps.length > 0 ||
        !!out.searchQuery.trim()
  )
    return null;
  const {
    status,
    observations,
    questions,
    steps,
    searchQuery,
    limitations,
    findings,
  } = out;
  const projected = {
    status,
    observations,
    questions,
    steps,
    searchQuery,
    limitations,
    ...(findings ? { findings } : {}),
  };
  // Retain the existing mobile identity contract for a clean provider report.
  // Unexpected fields still require a fresh, explicitly projected object.
  return Object.keys(out).every((key) => Object.hasOwn(projected, key))
    ? out
    : projected;
}

export type ReportPreview = {
  area: VisualArea;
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
    !visibleVisualReport(session, now, session.area) ||
    preview?.area !== session.area ||
    preview?.sessionId !== session.id ||
    preview.attempts !== session.attempts ||
    !activeWindow(preview.expiresAt, now) ||
    Date.parse(preview.expiresAt) > Date.parse(session.expiresAt) ||
    typeof preview.jpeg !== "string" ||
    preview.jpeg.length > 8000000 ||
    preview.jpeg.length % 4 !== 0 ||
    !/^\/9j\/[A-Za-z0-9+/]+={0,2}$/.test(preview.jpeg)
  )
    return null;
  return "data:image/jpeg;base64," + preview.jpeg;
}
