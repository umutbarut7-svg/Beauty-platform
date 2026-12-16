import type { MvpVisualSession } from "@beauty-platform/types";

/** Render only the current, unexpired, server-confirmed report. Do not derive
 * facial, skin, health, or similarity scores from narrative observations. */
export function visibleVisualReport(
  session: MvpVisualSession | null,
  now = Date.now(),
) {
  if (
    !session ||
    !session.output ||
    !Number.isFinite(Date.parse(session.expiresAt)) ||
    Date.parse(session.expiresAt) <= now
  )
    return null;
  if (
    (session.status !== "PLAN" && session.status !== "NEEDS_INFORMATION") ||
    session.status !== session.output.status
  )
    return null;
  return session.output;
}
