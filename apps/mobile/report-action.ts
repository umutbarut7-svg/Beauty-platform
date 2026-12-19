import { canBookSharedSelection } from "./booking-options";
import { readVisualMatchingStatus } from "./visual-matching-view";
import type {
  MvpApiClient,
  MvpCatalog,
  SemanticMatches,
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
  action: () => void | Promise<void>,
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
  await action();
}

// Saved semantic matching currently exists only for hair. Never trigger a
// provider refresh or submit a booking when following a saved result.
export async function withMatchedService(
  api: Pick<MvpApiClient, "request">,
  session: MvpVisualSession,
  match: SemanticMatches["items"][number],
  current: () => boolean,
  denied: () => void,
  choose: (catalog: MvpCatalog, serviceId: string) => Promise<void>,
  unavailable: () => void,
) {
  if (!current()) return;
  if (
    session.area !== "HAIR" ||
    session.status !== "PLAN" ||
    !validSession(session, "HAIR") ||
    !visibleVisualReport(session)
  ) {
    denied();
    return;
  }
  let saved;
  try {
    saved = readVisualMatchingStatus(
      await api.request<unknown>(
        "/mvp/v1/visual/sessions/" +
          encodeURIComponent(session.id) +
          "/matches",
      ),
    );
  } catch {
    if (current()) denied();
    return;
  }
  if (!current()) return;
  const found = saved.result?.items.find(
    (row) =>
      row.businessId === match.businessId &&
      row.serviceId === match.serviceId &&
      row.businessName === match.businessName &&
      row.serviceName === match.serviceName,
  );
  if (!found) {
    denied();
    return;
  }
  const catalog = await api.request<MvpCatalog>(
    "/mvp/v1/catalog/" + encodeURIComponent(found.businessId),
  );
  if (!current()) return;
  if (
    catalog.name !== found.businessName ||
    catalog.services.find((s) => s.id === found.serviceId)?.name !==
      found.serviceName ||
    !canBookSharedSelection(catalog, {
      businessId: found.businessId,
      serviceId: found.serviceId,
    })
  ) {
    unavailable();
    return;
  }
  await withCurrentPlan(api, session, "HAIR", current, denied, () =>
    choose(catalog, found.serviceId),
  );
}
