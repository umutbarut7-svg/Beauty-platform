import type { MvpApiClient } from "./mvp-client.js";
import type {
  MvpVisualSession,
  VisualArea,
  VisualComparison,
} from "./mvp-visual.js";
import {
  activeWindow,
  visibleVisualReport,
  reportPreviewUri,
  type ReportPreview,
} from "./visual-report-read.js";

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
        !row ||
        typeof row.sessionId !== "string" ||
        !/^[a-zA-Z0-9_-]{1,100}$/.test(row.sessionId) ||
        !Number.isSafeInteger(row.attempts) ||
        row.attempts < 1 ||
        row.attempts > 3 ||
        typeof row.storedAt !== "string" ||
        !activeWindow(row.storedAt, Number.NEGATIVE_INFINITY) ||
        Date.parse(row.storedAt) > now,
    ) ||
    before.sessionId === after.sessionId ||
    Date.parse(before.storedAt) >= Date.parse(after.storedAt)
  )
    return null;
  const project = ({ sessionId, attempts, storedAt }: typeof before) => ({
    sessionId,
    attempts,
    storedAt,
  });
  return [project(before), project(after)] as const;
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

// Read-only, area-scoped and all-or-nothing. No preview is requested if
// either report has become invalid, or if the private view is no longer active.
export async function readVisualProgressFrames(
  api: Pick<MvpApiClient, "request">,
  area: VisualArea,
  isCurrent: () => boolean,
  now: () => number = Date.now,
) {
  if (!isCurrent()) return null;
  const query = "?area=" + area;
  const raw = await api.request<unknown>("/mvp/v1/visual/comparison" + query);
  if (!isCurrent()) return null;
  const pair = comparisonPair(raw, area, now());
  if (!pair) return null;
  const path = (id: string) =>
    "/mvp/v1/visual/sessions/" + encodeURIComponent(id);
  const sessions = await Promise.all(
    pair.map((row) =>
      api.request<MvpVisualSession>(path(row.sessionId) + query),
    ),
  );
  if (!isCurrent()) return null;
  if (
    sessions.some(
      (session, i) =>
        !session ||
        session.id !== pair[i]!.sessionId ||
        session.area !== area ||
        session.status !== "PLAN" ||
        session.attempts !== pair[i]!.attempts ||
        !visibleVisualReport(session, now(), area),
    )
  )
    throw new Error("PAIR_UNAVAILABLE");
  const previews = await Promise.all(
    pair.map((row) =>
      api.request<ReportPreview>(path(row.sessionId) + "/preview" + query),
    ),
  );
  if (!isCurrent()) return null;
  const frames = comparisonFrames(pair, sessions, previews, area, now());
  if (!frames) throw new Error("PAIR_UNAVAILABLE");
  return frames;
}
