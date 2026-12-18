import {
  visualCosmeticServiceTerm,
  visualTargetCosmeticServiceTerm,
} from "@beauty-platform/types";
import type {
  VisualExpertOptions,
  DesiredLookExpertScope,
  MvpVisualSession,
  MvpCatalog,
  MvpApiClient,
} from "@beauty-platform/types";
import { canBookSharedSelection } from "./booking-options";
import { withCurrentPlan } from "./report-action";

const invalid = () => new Error("Uzman seçenekleri doğrulanamadı.");
const identifier = (value: unknown): value is string =>
  typeof value === "string" && /^[A-Za-z0-9_-]{1,64}$/.test(value);
const label = (value: unknown): value is string =>
  typeof value === "string" &&
  !!value.trim() &&
  value.length <= 500 &&
  !/[\p{Cc}\p{Cf}]/u.test(value);
const count = (value: unknown): value is number =>
  Number.isSafeInteger(value) && Number(value) >= 0;
const record = (value: unknown): Record<string, unknown> => {
  if (!value || typeof value !== "object" || Array.isArray(value))
    throw invalid();
  return value as Record<string, unknown>;
};
export function readExpertOptions(
  raw: unknown,
  session: MvpVisualSession,
  target?: DesiredLookExpertScope,
): VisualExpertOptions {
  const row = record(raw);
  const normalizeTerm = target
    ? visualTargetCosmeticServiceTerm
    : visualCosmeticServiceTerm;
  const term = normalizeTerm(
    session.area,
    target?.serviceTerm ?? session.output?.searchQuery ?? "",
  );
  if (
    (target &&
      (row.basis !== "CUSTOMER_SELECTED_TARGET_SERVICE" ||
        row.targetPhotoId !== target.targetPhotoId ||
        row.attempts !== target.attempts ||
        target.attempts !== session.attempts)) ||
    (!target &&
      (row.basis !== undefined ||
        row.targetPhotoId !== undefined ||
        row.attempts !== undefined)) ||
    row.area !== session.area ||
    row.sessionId !== session.id ||
    typeof row.status !== "string" ||
    !["OPTIONS", "NO_MATCH", "CONSULTATION_UNCLEAR"].includes(row.status) ||
    (row.status === "OPTIONS"
      ? row.serviceTerm !== term || !term
      : row.serviceTerm !== null && (!term || row.serviceTerm !== term)) ||
    typeof row.truncated !== "boolean" ||
    !Array.isArray(row.items) ||
    row.items.length > 12 ||
    (row.status === "OPTIONS" ? !row.items.length : !!row.items.length)
  )
    throw invalid();
  const seen = new Set<string>();
  const items = row.items.map((value: unknown) => {
    const d = record(value);
    if (
      !identifier(d.businessId) ||
      !identifier(d.serviceId) ||
      !identifier(d.staffId) ||
      !label(d.businessName) ||
      !label(d.serviceName) ||
      !label(d.staffName) ||
      normalizeTerm(session.area, d.serviceName) !== term ||
      !count(d.completedAppointments) ||
      !count(d.approvedPortfolioCount) ||
      !Array.isArray(d.cities) ||
      d.cities.length > 10 ||
      d.cities.some((city) => !label(city)) ||
      new Set(d.cities).size !== d.cities.length
    )
      throw invalid();
    const key = d.businessId + ":" + d.serviceId + ":" + d.staffId;
    if (seen.has(key)) throw invalid();
    seen.add(key);
    const rating = d.rating === null ? null : record(d.rating);
    if (
      rating &&
      (typeof rating.average !== "number" ||
        !Number.isFinite(rating.average) ||
        rating.average < 1 ||
        rating.average > 5 ||
        !count(rating.count) ||
        !rating.count)
    )
      throw invalid();
    return {
      businessId: d.businessId,
      serviceId: d.serviceId,
      staffId: d.staffId,
      businessName: d.businessName,
      serviceName: d.serviceName,
      staffName: d.staffName,
      completedAppointments: d.completedAppointments,
      approvedPortfolioCount: d.approvedPortfolioCount,
      rating: rating
        ? { average: rating.average as number, count: rating.count as number }
        : null,
      cities: d.cities as string[],
    };
  });
  return {
    area: session.area,
    sessionId: session.id,
    status: row.status as VisualExpertOptions["status"],
    serviceTerm: row.serviceTerm as string | null,
    truncated: row.truncated,
    items,
  };
}
export function expertsPath(
  session: MvpVisualSession,
  target?: DesiredLookExpertScope,
) {
  if (
    !identifier(session.id) ||
    !["HAIR", "SKIN", "NAIL"].includes(session.area)
  )
    throw invalid();
  if (target) {
    if (
      !identifier(target.targetPhotoId) ||
      target.attempts !== session.attempts ||
      ![1, 2, 3].includes(target.attempts) ||
      !visualTargetCosmeticServiceTerm(session.area, target.serviceTerm)
    )
      throw invalid();
    return (
      "/mvp/v1/visual/sessions/" +
      encodeURIComponent(session.id) +
      "/target/" +
      encodeURIComponent(target.targetPhotoId) +
      "/experts?area=" +
      session.area +
      "&attempt=" +
      target.attempts +
      "&service=" +
      encodeURIComponent(target.serviceTerm)
    );
  }
  return (
    "/mvp/v1/visual/sessions/" +
    encodeURIComponent(session.id) +
    "/experts?area=" +
    session.area
  );
}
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
    const latest = readExpertOptions(
      await api.request<unknown>(expertsPath(session, target)),
      session,
      target,
    );
    if (!current()) return;
    const matches = (item: VisualExpertOptions["items"][number]) =>
      item.businessId === option.businessId &&
      item.serviceId === option.serviceId &&
      item.staffId === option.staffId &&
      item.staffName === option.staffName &&
      item.businessName === option.businessName &&
      item.serviceName === option.serviceName;
    const found = latest.items.find(matches);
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
        if (target) {
          // Recheck the exact pair immediately before handing off. A still-live
          // self report is insufficient if only the comparison was withdrawn.
          const final = readExpertOptions(
            await api.request<unknown>(expertsPath(session, target)),
            session,
            target,
          );
          if (!current()) return;
          if (!final.items.some(matches)) {
            denied();
            return;
          }
        }
        if (current()) await choose(catalog, found.serviceId, found.staffId);
      },
    );
  } catch {
    if (current()) denied();
  }
}
