import {
  activeWindow,
  visibleVisualReport,
  type MvpVisualSession,
  type MvpVisualSessionSummary,
  type VisualArea,
} from "@beauty-platform/types";

// The live panel and history use the same validated directory and comparison
// components. A comparison additionally requires the exact server-owned self
// consent from the active summary; never infer it from a previous upload.
export function liveReportActions(
  session: MvpVisualSession | undefined,
  area: VisualArea,
  uncertain: boolean,
  summaries: MvpVisualSessionSummary[] | null,
  now = Date.now(),
) {
  if (uncertain || !session || !visibleVisualReport(session, now, area))
    return null;
  if (session.status !== "PLAN") return null;
  const source = summaries?.find(
    (item) =>
      item.id === session.id &&
      item.area === area &&
      item.status === "PLAN" &&
      activeWindow(item.expiresAt, now) &&
      Date.parse(item.expiresAt) >= Date.parse(session.expiresAt) &&
      /^[A-Za-z0-9_-]{1,64}$/.test(item.consentId),
  );
  return { session, sourceConsentId: source?.consentId };
}
