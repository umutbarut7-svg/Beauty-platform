import type {
  MvpApiClient,
  MvpVisualSession,
  VisualArea,
} from "@beauty-platform/types";
import {
  areaCapability,
  areaReadinessMessage,
  visibleVisualReport,
} from "./visual-report-view";
import { canAnalyze, validSession } from "./visual-session-guard";

// Protect the interval before React renders busy, including both authenticated
// reads and the explicit action. Server-side cost admission remains authoritative.
export class VisualAdmission {
  private busy = false;
  async run(
    api: Pick<MvpApiClient, "request">,
    area: VisualArea,
    session: MvpVisualSession,
    answers: string[],
    current: () => boolean,
    submit: () => Promise<void>,
  ) {
    if (this.busy || !current() || !canAnalyze(session, area, answers)) return;
    this.busy = true;
    try {
      const capability = areaCapability(
        await api.request("/mvp/v1/photos/policy?area=" + area),
        area,
      );
      if (!current()) return;
      if (!capability.available) return areaReadinessMessage(capability);
      const fresh = await api.request<MvpVisualSession>(
        "/mvp/v1/visual/sessions/" +
          session.id +
          (area === "HAIR" ? "" : "?area=" + area),
      );
      if (!current()) return;
      if (
        !validSession(fresh, area, session) ||
        fresh.attempts !== session.attempts ||
        fresh.status !== session.status ||
        !canAnalyze(fresh, area, answers) ||
        (fresh.status === "NEEDS_INFORMATION" &&
          !visibleVisualReport(fresh, Date.now(), area))
      )
        return "Analiz kaydı değişti. Devam etmek için analiz durumunu yenile.";
      await submit();
    } finally {
      this.busy = false;
    }
  }
}
