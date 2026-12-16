import type {
  MvpVisualSession,
  VisualArea,
  VisualComparison,
} from "@beauty-platform/types";
import {
  visibleVisualReport,
  reportPreviewUri,
  type ReportPreview,
} from "./visual-report-view";

export function comparisonPair(
  value: unknown,
  area: VisualArea,
  now = Date.now(),
) {
  const candidate = value as VisualComparison | null;
  if (
    candidate?.area !== area ||
    !Array.isArray(candidate.items) ||
    candidate.items.length !== 2
  )
    return null;
  const [before, after] = candidate.items;
  if (
    !before ||
    !after ||
    candidate.items.some(
      (row) =>
        typeof row.sessionId !== "string" ||
        !/^[a-zA-Z0-9_-]{1,100}$/.test(row.sessionId) ||
        !Number.isSafeInteger(row.attempts) ||
        row.attempts < 1 ||
        typeof row.storedAt !== "string" ||
        !Number.isFinite(Date.parse(row.storedAt)) ||
        Date.parse(row.storedAt) > now,
    ) ||
    before.sessionId === after.sessionId ||
    Date.parse(before.storedAt) >= Date.parse(after.storedAt)
  )
    return null;
  return [before, after] as const;
}
export function comparisonFrames(
  pair: NonNullable<ReturnType<typeof comparisonPair>>,
  sessions: readonly MvpVisualSession[],
  previews: readonly ReportPreview[],
  area: VisualArea,
  now = Date.now(),
) {
  if (sessions.length !== 2 || previews.length !== 2) return null;
  const frames = pair.map((row, i) => {
    const session = sessions[i],
      preview = previews[i];
    if (
      !session ||
      !preview ||
      session.id !== row.sessionId ||
      session.attempts !== row.attempts ||
      session.status !== "PLAN" ||
      !visibleVisualReport(session, now, area)
    )
      return null;
    const uri = reportPreviewUri(session, preview, now);
    return uri
      ? {
          uri,
          storedAt: row.storedAt,
          expiresAt: Date.parse(preview.expiresAt),
        }
      : null;
  });
  if (!frames[0] || !frames[1]) return null;
  return [frames[0], frames[1]] as const;
}
