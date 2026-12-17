import type {
  MvpApiClient,
  MvpVisualSession,
  VisualArea,
} from "@beauty-platform/types";
import { validSession } from "./visual-session-guard";
import { visibleVisualReport } from "./visual-report-view";

// A second device may withdraw permission between polls. Verify the same
// report immediately before handing a suggestion to another screen.
export async function withCurrentPlan(
  api: Pick<MvpApiClient, "request">,
  session: MvpVisualSession,
  area: VisualArea,
  current: () => boolean,
  denied: () => void,
  action: () => void,
) {
  if (!current()) return;
  if (
    session.status !== "PLAN" ||
    !validSession(session, area) ||
    !visibleVisualReport(session, Date.now(), area)
  ) {
    denied();
    return;
  }
  let fresh: MvpVisualSession;
  try {
    fresh = await api.request<MvpVisualSession>(
      "/mvp/v1/visual/sessions/" +
        encodeURIComponent(session.id) +
        (area === "HAIR" ? "" : "?area=" + area),
    );
  } catch {
    if (current()) denied();
    return;
  }
  if (!current()) return;
  if (
    !validSession(fresh, area, session) ||
    fresh.status !== "PLAN" ||
    Date.parse(fresh.expiresAt) !== Date.parse(session.expiresAt)
  ) {
    denied();
    return;
  }
  action();
}
