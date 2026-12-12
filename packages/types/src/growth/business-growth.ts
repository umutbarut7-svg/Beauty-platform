export * from "./connect-channels.js";
export * from "./social-growth-summary.js";
export * from "./growth-summary-validation.js";
export * from "./growth-customer-metrics.js";
export * from "./growth-referral-validation.js";
export * from "./service-share.js";
import { parseGrowthSummary } from "./growth-summary-validation.js";
import {
  parseBookingSummary,
  parseRetentionSummary,
} from "./growth-customer-metrics.js";
import { parseReferralSummary } from "./growth-referral-validation.js";
import type { MvpApiClient } from "../mvp-client.js";
import { object, resourceId } from "../finance/financial-cash.js";
const count = (v: unknown): v is string =>
  typeof v === "string" && /^(0|[1-9][0-9]{0,18})$/.test(v);
export function parseBookingCohort(input: unknown) {
  const r = object(input);
  if (
    r.metric !== "CREATED_BOOKING_COHORT_CURRENT_OUTCOME" ||
    r.channelAttribution !== "NOT_VERIFIED" ||
    typeof r.since !== "string" ||
    typeof r.until !== "string" ||
    Date.parse(r.until) - Date.parse(r.since) !== 30 * 86400000 ||
    !count(r.total) ||
    !count(r.completed) ||
    !count(r.cancelled) ||
    !count(r.noShow) ||
    !count(r.open) ||
    !count(r.unresolved)
  )
    throw new Error("Invalid booking cohort");
  const total = BigInt(r.total),
    unresolved = BigInt(r.unresolved);
  if (
    [r.completed, r.cancelled, r.noShow, r.open, r.unresolved].reduce(
      (a, v) => a + BigInt(v),
      0n,
    ) !== total ||
    r.dataState !==
      (total === 0n
        ? "NO_OBSERVED_BOOKINGS"
        : unresolved > 0n
          ? "REVIEW_REQUIRED"
          : "OBSERVED")
  )
    throw new Error("Inconsistent booking cohort");
  return {
    since: r.since,
    until: r.until,
    total: r.total,
    completed: r.completed,
    cancelled: r.cancelled,
    noShow: r.noShow,
    open: r.open,
    unresolved: r.unresolved,
    dataState: r.dataState,
  };
}
export function parseGrowthDashboard(raw: unknown, businessId: string) {
  const r = object(raw);
  if (!resourceId(businessId) || r.businessId !== businessId)
    throw new Error("Growth scope mismatch");
  const attribution = parseGrowthSummary(r.attribution),
    bookings = parseBookingSummary(r.bookings),
    retention = parseRetentionSummary(r.retention),
    referrals = parseReferralSummary(r.referrals),
    cohort = parseBookingCohort(r.cohort);
  if (!attribution || !bookings || !retention || !referrals)
    throw new Error("Invalid growth dashboard");
  return { businessId, attribution, bookings, retention, referrals, cohort };
}
export type Dashboard = ReturnType<typeof parseGrowthDashboard>;
export async function readGrowthDashboard(
  api: Pick<MvpApiClient, "request">,
  businessId: string,
) {
  if (!resourceId(businessId)) throw new Error("Invalid business");
  return parseGrowthDashboard(
    await api.request<unknown>(
      "/businesses/" + businessId + "/growth/dashboard",
    ),
    businessId,
  );
}
export async function readShareCandidates(
  api: Pick<MvpApiClient, "request">,
  businessId: string,
) {
  if (!resourceId(businessId)) throw new Error("Invalid business");
  const raw = await api.request<unknown>(
    "/businesses/" + businessId + "/services",
  );
  if (!Array.isArray(raw) || raw.length > 500)
    throw new Error("Service list unavailable");
  const seen = new Set<string>();
  return raw
    .map((v) => {
      const r = object(v);
      if (
        r.businessId !== businessId ||
        !resourceId(r.id) ||
        seen.has(r.id) ||
        typeof r.name !== "string" ||
        !r.name.trim() ||
        r.name.length > 500 ||
        typeof r.isActive !== "boolean" ||
        typeof r.isBookable !== "boolean"
      )
        throw new Error("Invalid service scope");
      seen.add(r.id);
      return { id: r.id, name: r.name, available: r.isActive && r.isBookable };
    })
    .filter((r) => r.available);
}

export const demandWindows = [
  "ROLLING_7_DAYS",
  "ROLLING_30_DAYS",
  "ROLLING_90_DAYS",
] as const;
export type DemandWindow = (typeof demandWindows)[number];
export const demandStates = {
  ZERO: "Kayıtlı değer sıfır",
  NO_DATA: "Veri yok",
  INSUFFICIENT_DATA: "Yeterli veri yok",
  AVAILABLE: "Veri mevcut",
  NO_MATCH: "Eşleşme yok",
  STALE_DATA: "Veri güncel değil",
  INVALID_SCOPE: "Kapsam geçersiz",
} as const;
export const demandNames = {
  SEARCH: "Arama",
  DISCOVERY_IMPRESSION: "Keşfet gösterimi",
  PROFILE_VIEW: "Profil görüntüleme",
  SERVICE_VIEW: "Hizmet görüntüleme",
  MATCH_REQUEST: "Eşleşme isteği",
  BOOKING_INTENT: "Randevu niyeti",
  BOOKING_ATTEMPT: "Randevu girişimi",
  COMPLETED_BOOKING: "Tamamlanan randevu",
  UNFULFILLED_DEMAND: "Karşılanamayan talep",
  NO_MATCH: "Eşleşme yok",
  AVAILABILITY_MISS: "Müsaitlik bulunamadı",
  REPEAT_DEMAND: "Tekrarlanan talep",
  PREDICTED_DEMAND: "Talep tahmini",
} as const;
export const demandSources = {
  OBSERVED: "Gözlem",
  DERIVED: "Türetilmiş veri",
  PREDICTED: "Tahmin",
} as const;
const own = <T extends object>(o: T, k: unknown): k is keyof T =>
  typeof k === "string" && Object.prototype.hasOwnProperty.call(o, k);
const date = (v: unknown): v is string =>
  typeof v === "string" && v.length <= 40 && Number.isFinite(Date.parse(v));
export function parseDemandDashboard(
  raw: unknown,
  businessId: string,
  window: DemandWindow,
) {
  const r = object(raw);
  if (
    !resourceId(businessId) ||
    r.businessId !== businessId ||
    r.window !== window ||
    !demandWindows.includes(window) ||
    !own(demandStates, r.status) ||
    !Array.isArray(r.signals) ||
    r.signals.length > 20
  )
    throw new Error("Demand scope mismatch");
  let snapshot: null | {
    periodStart: string;
    periodEnd: string;
    observedAt: string;
  } = null;
  if (r.snapshot !== null) {
    const x = object(r.snapshot);
    if (
      x.window !== window ||
      !date(x.periodStart) ||
      !date(x.periodEnd) ||
      !date(x.observedAt) ||
      Date.parse(x.periodStart) >= Date.parse(x.periodEnd)
    )
      throw new Error("Invalid demand snapshot");
    snapshot = {
      periodStart: x.periodStart,
      periodEnd: x.periodEnd,
      observedAt: x.observedAt,
    };
  } else if (r.status !== "NO_DATA") throw new Error("Missing demand snapshot");
  const seen = new Set<string>();
  const signals = r.signals.map((v) => {
    const s = object(v);
    const review = s.review ?? null;
    if (
      !resourceId(s.id) ||
      seen.has(s.id) ||
      s.timeWindow !== window ||
      !own(demandNames, s.signalType) ||
      !own(demandSources, s.source) ||
      !own(demandStates, s.dataState) ||
      typeof s.value !== "string" ||
      !/^\d{1,12}(?:\.\d{1,4})?$/.test(s.value) ||
      !date(s.observedAt) ||
      (review !== null &&
        ((review !== "PENDING" && review !== "REVIEWED") ||
          s.signalType !== "UNFULFILLED_DEMAND" ||
          s.source !== "OBSERVED"))
    )
      throw new Error("Invalid demand observation");
    seen.add(s.id);
    return {
      id: s.id,
      signalType: s.signalType,
      source: s.source,
      dataState: s.dataState,
      value: s.value,
      observedAt: s.observedAt,
      review,
    };
  });
  return { businessId, window, status: r.status, snapshot, signals };
}
export type DemandDashboard = ReturnType<typeof parseDemandDashboard>;
export async function readDemandDashboard(
  api: Pick<MvpApiClient, "request">,
  businessId: string,
  window: DemandWindow,
) {
  if (!resourceId(businessId) || !demandWindows.includes(window))
    throw new Error("Invalid demand scope");
  return parseDemandDashboard(
    await api.request<unknown>(
      "/businesses/" +
        businessId +
        "/marketplace/demand/dashboard?window=" +
        window,
    ),
    businessId,
    window,
  );
}

export async function reviewDemandSignal(
  api: Pick<MvpApiClient, "request">,
  dashboard: DemandDashboard,
  signalId: string,
) {
  if (
    !resourceId(dashboard.businessId) ||
    !resourceId(signalId) ||
    !dashboard.signals.some((s) => s.id === signalId && s.review === "PENDING")
  )
    throw new Error("Invalid demand review scope");
  const receipt = object(
    await api.request<unknown>(
      `/businesses/${dashboard.businessId}/marketplace/demand/${signalId}/review`,
      "POST",
    ),
  );
  if (receipt.id !== signalId || receipt.status !== "REVIEWED")
    throw new Error("Invalid demand review receipt");
}
