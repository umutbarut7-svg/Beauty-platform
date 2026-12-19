import {
  visualCosmeticServiceTerm,
  visualTargetCosmeticServiceTerm,
  type VisualExpertOptions,
  type DesiredLookExpertScope,
  type MvpVisualSession,
} from "./mvp-visual.js";
import type { MvpApiClient } from "./mvp-client.js";
import {
  sharedBookingEnabled,
  readPublishedBooking,
} from "./published-share-service.js";
import { visibleVisualReport } from "./visual-report-read.js";
import { validSession } from "./visual-session-guard.js";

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

// Directory reads never make a model request. On web, hand off only to the
// existing exact published service/expert booking route. Check both grants
// and assignment again after reading the public offer.
export async function readVisualExperts(
  api: Pick<MvpApiClient, "request">,
  session: MvpVisualSession,
  current: () => boolean,
  target?: DesiredLookExpertScope,
  now: () => number = Date.now,
) {
  if (
    !current() ||
    session.status !== "PLAN" ||
    !visibleVisualReport(session, now(), session.area)
  )
    return null;
  const result = readExpertOptions(
    await api.request<unknown>(expertsPath(session, target)),
    session,
    target,
  );
  return current() && visibleVisualReport(session, now(), session.area)
    ? result
    : null;
}
export async function prepareVisualExpertBooking(
  api: Pick<MvpApiClient, "request">,
  session: MvpVisualSession,
  option: VisualExpertOptions["items"][number],
  bookingSetting: string | undefined,
  current: () => boolean,
  target?: DesiredLookExpertScope,
  now: () => number = Date.now,
) {
  const booking = {
    businessId: option.businessId,
    serviceId: option.serviceId,
    professionalId: option.staffId,
  };
  if (!current() || !sharedBookingEnabled(bookingSetting, booking)) return null;
  const same = (item: VisualExpertOptions["items"][number]) =>
    item.businessId === option.businessId &&
    item.serviceId === option.serviceId &&
    item.staffId === option.staffId &&
    item.businessName === option.businessName &&
    item.serviceName === option.serviceName &&
    item.staffName === option.staffName;
  const options = await readVisualExperts(api, session, current, target, now);
  if (!current() || !options?.items.some(same)) return null;
  const service = await readPublishedBooking(api, booking);
  if (
    !current() ||
    !service ||
    service.business.name !== option.businessName ||
    service.service.name !== option.serviceName ||
    service.professionals[0]?.displayName !== option.staffName
  )
    return null;
  const fresh = await api.request<MvpVisualSession>(
    "/mvp/v1/visual/sessions/" +
      encodeURIComponent(session.id) +
      "?area=" +
      session.area,
  );
  if (
    !current() ||
    !fresh ||
    fresh.id !== session.id ||
    !validSession(fresh, session.area, session, now()) ||
    fresh.attempts !== session.attempts ||
    fresh.status !== "PLAN" ||
    Date.parse(fresh.expiresAt) !== Date.parse(session.expiresAt) ||
    !visibleVisualReport(fresh, now(), session.area)
  )
    return null;
  const latest = await readVisualExperts(api, fresh, current, target, now);
  if (!current() || !latest?.items.some(same)) return null;
  return { target: booking, service };
}
