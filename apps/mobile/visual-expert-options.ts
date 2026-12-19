import { readVisualExperts } from "@beauty-platform/types";
export { expertsPath, readExpertOptions } from "@beauty-platform/types";
import type {
  VisualExpertOptions,
  DesiredLookExpertScope,
  MvpVisualSession,
  MvpCatalog,
  MvpApiClient,
} from "@beauty-platform/types";
import { canBookSharedSelection } from "./booking-options";
import { withCurrentPlan } from "./report-action";

export async function withExpertOption(
  api: Pick<MvpApiClient, "request">,
  session: MvpVisualSession,
  option: VisualExpertOptions["items"][number],
  current: () => boolean,
  denied: () => void,
  choose: (
    catalog: MvpCatalog,
    serviceId: string,
    staffId: string,
  ) => Promise<void>,
  target?: DesiredLookExpertScope,
) {
  if (!current()) return;
  try {
    const latest = await readVisualExperts(api, session, current, target);
    if (!current()) return;
    const matches = (item: VisualExpertOptions["items"][number]) =>
      item.businessId === option.businessId &&
      item.serviceId === option.serviceId &&
      item.staffId === option.staffId &&
      item.staffName === option.staffName &&
      item.businessName === option.businessName &&
      item.serviceName === option.serviceName;
    const found = latest?.items.find(matches);
    if (!found) {
      denied();
      return;
    }
    const catalog = await api.request<MvpCatalog>(
      "/mvp/v1/catalog/" + encodeURIComponent(found.businessId),
    );
    if (!current()) return;
    if (
      catalog.isVerified !== true ||
      catalog.name !== found.businessName ||
      catalog.services.find((s) => s.id === found.serviceId)?.name !==
        found.serviceName ||
      catalog.staff.find((s) => s.id === found.staffId)?.displayName !==
        found.staffName ||
      !canBookSharedSelection(catalog, {
        businessId: found.businessId,
        serviceId: found.serviceId,
        professionalId: found.staffId,
      })
    ) {
      denied();
      return;
    }
    await withCurrentPlan(
      api,
      session,
      session.area,
      current,
      denied,
      async () => {
        // Directory assignment/public eligibility can change independently of
        // the live report. Recheck the exact pair for both self and target
        // immediately before passing only the public catalogue selection.
        const final = await readVisualExperts(api, session, current, target);
        if (!current()) return;
        if (!final?.items.some(matches)) {
          denied();
          return;
        }
        if (current()) await choose(catalog, found.serviceId, found.staffId);
      },
    );
  } catch {
    if (current()) denied();
  }
}
