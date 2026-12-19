import type { GoogleRating } from "./google-places.js";
/** A lightweight response shared by platform health checks. */
export interface HealthStatus {
  readonly service: string;
  readonly status: "ok";
}

export function createHealthStatus(service: string): HealthStatus {
  return { service, status: "ok" };
}

export const USER_ROLES = [
  "SUPER_ADMIN",
  "BUSINESS_OWNER",
  "BUSINESS_ADMIN",
  "STAFF",
  "CUSTOMER",
] as const;

export type UserRole = (typeof USER_ROLES)[number];

export const BUSINESS_ROLES = [
  "BUSINESS_OWNER",
  "BUSINESS_ADMIN",
  "MANAGER",
  "STAFF",
] as const;

export type BusinessRole = (typeof BUSINESS_ROLES)[number];

/** PENDING and IN_PROGRESS are the backward-compatible BOOKED and IN_SERVICE states. */
export const APPOINTMENT_STATUSES = [
  "PENDING",
  "CONFIRMED",
  "CHECKED_IN",
  "IN_PROGRESS",
  "COMPLETED",
  "CANCELLED",
  "NO_SHOW",
] as const;

export type AppointmentStatus = (typeof APPOINTMENT_STATUSES)[number];

const TRANSITIONS: Record<AppointmentStatus, readonly AppointmentStatus[]> = {
  PENDING: ["CONFIRMED", "CHECKED_IN", "CANCELLED", "NO_SHOW"],
  CONFIRMED: ["CHECKED_IN", "CANCELLED", "NO_SHOW"],
  CHECKED_IN: ["IN_PROGRESS", "CANCELLED"],
  IN_PROGRESS: ["COMPLETED"],
  COMPLETED: [],
  CANCELLED: [],
  NO_SHOW: [],
};

export function canTransitionAppointment(
  from: AppointmentStatus,
  to: AppointmentStatus,
): boolean {
  return TRANSITIONS[from].includes(to);
}

export function nextAppointmentStatuses(
  from: AppointmentStatus,
): readonly AppointmentStatus[] {
  return TRANSITIONS[from];
}

export const NOTIFICATION_CHANNELS = [
  "IN_APP",
  "EMAIL",
  "SMS",
  "PUSH",
  "WHATSAPP",
] as const;
export type NotificationChannel = (typeof NOTIFICATION_CHANNELS)[number];
export const NOTIFICATION_CATEGORIES = [
  "BOOKING",
  "BOOKING_REMINDER",
  "BOOKING_CHANGE",
  "DEMAND",
  "BEAUTY_JOB",
  "RESULT",
  "PAYMENT",
  "SECURITY",
  "SYSTEM",
  "MARKETING",
] as const;
export type NotificationCategory = (typeof NOTIFICATION_CATEGORIES)[number];
export const NOTIFICATION_STATUSES = [
  "PENDING",
  "SCHEDULED",
  "PROCESSING",
  "SENT",
  "DELIVERED",
  "FAILED",
  "CANCELLED",
  "SKIPPED",
] as const;
export type NotificationStatus = (typeof NOTIFICATION_STATUSES)[number];
export const MESSAGE_STATUSES = ["SENT", "DELIVERED", "READ"] as const;
export type MessageStatus = (typeof MESSAGE_STATUSES)[number];

export const SEARCH_SORTS = [
  "RELEVANCE",
  "RATING",
  "PRICE_ASC",
  "PRICE_DESC",
  "DISTANCE",
] as const;
export type SearchSort = (typeof SEARCH_SORTS)[number];
export const DISCOVERY_INTENT_SOURCES = ["TEXT", "VOICE", "PHOTO"] as const;
export type DiscoveryIntentSource = (typeof DISCOVERY_INTENT_SOURCES)[number];
export type DiscoveryEntityType =
  "ALL" | "BUSINESS" | "SERVICE" | "PROFESSIONAL";
export interface DiscoverySearchQuery {
  market?: string;
  locale?: string;
  currency?: string;
  timezone?: string;
  countryCode?: string;
  query?: string;
  categoryId?: string;
  category?: string;
  subcategoryId?: string;
  serviceTypeId?: string;
  capability?: string;
  professionalSkill?: string;
  verifiedResultSkill?: string;
  serviceId?: string;
  service?: string;
  professionalId?: string;
  professional?: string;
  businessId?: string;
  business?: string;
  locationId?: string;
  location?: string;
  city?: string;
  district?: string;
  latitude?: number;
  longitude?: number;
  radiusKm?: number;
  minPrice?: number;
  maxPrice?: number;
  minDurationMinutes?: number;
  maxDurationMinutes?: number;
  minRating?: number;
  verifiedOnly?: boolean;
  availableFrom?: string;
  availableTo?: string;
  sort?: SearchSort;
  cursor?: string;
  limit?: number;
  entityType?: DiscoveryEntityType;
}
export interface DiscoveryIntent extends DiscoverySearchQuery {
  source: DiscoveryIntentSource;
  userId?: string;
  customerId?: string;
  attributes?: Readonly<Record<string, string | number | boolean>>;
}
export * as portfolio from "./portfolio.js";
export * as bookingBasket from "./booking-basket.js";
export * as storefront from "./storefront.js";
export interface PublicBusinessSummary {
  coverImageUrl?: string | null;
  latitude?: number;
  longitude?: number;
  businessId: string;
  name: string;
  slug: string;
  description: string | null;
  logoUrl: string | null;
  city: string | null;
  district: string | null;
  categories: ReadonlyArray<{ id: string; name: string; slug: string }>;
  services: ReadonlyArray<{
    id: string;
    name: string;
    price: string;
    currency: string;
    durationMinutes: number;
  }>;
  professionals: ReadonlyArray<{
    id: string;
    displayName: string;
    title: string | null;
    portfolioLinks?: string[];
    completedAppointments: number;
    staffRating?: { average: number; count: number };
    expertiseScore: number | null;
  }>;
  rating: { average: number; count: number } | null;
  verified: boolean;
  priceRange: { min: string; max: string; currency: string } | null;
  nextAvailabilityAt: string | null;
  distanceKm: number | null;
  distanceMeters: number | null;
  resultProbability: number | null;
}
export interface DiscoverySearchResult extends PublicBusinessSummary {
  googleRating?: GoogleRating;
  ranking: { score: number; matchedSignals: readonly string[] };
}
export interface DiscoverySearchResponse {
  items: DiscoverySearchResult[];
  nextCursor: string | null;
  provider: "DATABASE";
  fallbackUsed: boolean;
  meta: {
    noMatch: boolean;
    totalCandidates: number;
    filteredCount: number;
    availabilityEvaluated: boolean;
  };
}
export interface SearchProviderStatus {
  provider: string;
  available: boolean;
  fallbackAvailable: boolean;
  reason?: string;
}

export const AGENT_INTENTS = [
  "DISCOVER_BUSINESS",
  "DISCOVER_SERVICE",
  "DISCOVER_PROFESSIONAL",
  "CHECK_AVAILABILITY",
  "CREATE_BOOKING",
  "MODIFY_BOOKING",
  "CANCEL_BOOKING",
  "VIEW_BOOKING",
  "BEAUTY_ADVICE",
  "BUSINESS_INSIGHT",
  "PROFESSIONAL_ASSISTANCE",
  "UNKNOWN",
] as const;
export type AgentIntent = (typeof AGENT_INTENTS)[number];
export type AgentSessionStatus =
  | "ACTIVE"
  | "NEEDS_INFORMATION"
  | "NEEDS_CONFIRMATION"
  | "EXECUTING"
  | "COMPLETED"
  | "FAILED"
  | "CANCELLED"
  | "NO_MATCH";
export interface AgentSmartQuestion {
  field: string;
  reason: string;
  priority: number;
  questionKey: string;
}
export interface AgentPendingActionSummary {
  actionId: string;
  toolName: string;
  summary: string;
  expiresAt: string;
}
export interface AgentResponse {
  sessionId: string;
  status: AgentSessionStatus;
  message: string;
  intent: AgentIntent;
  goal: string | null;
  question: AgentSmartQuestion | null;
  options: unknown[];
  pendingAction: AgentPendingActionSummary | null;
  result: unknown | null;
  meta: { noMatch: boolean; capability?: "AVAILABLE" | "NOT_AVAILABLE" };
}

export {
  createOrzellShareLink,
  parseOrzellShareLink,
} from "./everywhere-link.js";
export type { OrzellShareTarget } from "./everywhere-link.js";
export {
  parsePublishedShareService,
  historicalBookingTarget,
  readPublishedBooking,
  sharedBookingEnabled,
} from "./published-share-service.js";
export type { PublishedShareService } from "./published-share-service.js";

export * from "./mvp-visual.js";

export * from "./mvp-client.js";
export { formatMinorUnits } from "./money.js";

export * from "./mvp-inventory.js";
export * from "./appointment-materials.js";
export * from "./mvp-b2b.js";

export * as financialCash from "./finance/financial-cash.js";
export * as ticketDesk from "./finance/ticket-desk.js";
export * as dailyClose from "./finance/daily-close.js";
export * as financialReconciliation from "./finance/financial-reconciliation.js";
export * as financialForecast from "./finance/financial-forecast.js";
export * as accountingExport from "./finance/accounting-export.js";
export * as invoiceHandoffs from "./finance/invoice-handoffs.js";
export * as staffFinance from "./finance/staff-finance.js";
export * as tenderLinks from "./finance/tender-links.js";
export * as recoveryReview from "./finance/recovery-review.js";

export * as businessCustomers from "./business-customers.js";
export * as businessInventory from "./business-inventory.js";

export * from "./appointment-consultation.js";
export * as businessAppointments from "./business-appointments.js";

export { parseProductRows } from "./product-import.js";
export {
  normalizeProductVariant,
  productVariantLabel,
} from "./product-variant.js";

export * as businessSchedule from "./business-schedule.js";

export * as cashRecovery from "./finance/cash-recovery.js";

export * as appointmentCollection from "./finance/appointment-collection.js";

export * as salesTicket from "./finance/sales-ticket.js";

export * as salesRecovery from "./finance/sales-recovery.js";

export * as ticketReturn from "./finance/ticket-return.js";

export * from "./assistant/assistant-client.js";

export * from "./assistant/assistant-result-routing.js";

export * from "./assistant/assistant-result-cards.js";
export * from "./assistant/business-operations-result.js";

export * from "./assistant/professional-assistant-results.js";

export * from "./assistant/beauty-assistant-results.js";

export * from "./assistant/assistant-care-suggestions.js";

export * from "./assistant/assistant-service-history.js";

export * from "./assistant/observation-views.js";

export * from "./assistant/assistant-prompts.js";

export * as businessGrowth from "./growth/business-growth.js";

export * as serviceMatch from "./service-match.js";
export { discoverySearchKey } from "./discovery-search-key.js";

export {
  parsePassportPage,
  appendPassportPage,
  passportServiceName,
  passportVisitDate,
  passportUsedProducts,
  passportProductNames,
  type PassportEntry,
} from "./passport-page.js";
export * as customerPanel from "./customer-panel.js";

export * as campaignLinks from "./growth/campaign-link.js";

export * from "./demand-notices.js";
export * as customerDemand from "./customer-demand.js";

export * as customerAssistant from "./assistant/customer-assistant.js";

export * as launchGrowth from "./growth/launch-growth.js";

export * as signedTender from "./finance/signed-tender.js";
export * as operatingExpenses from "./finance/operating-expenses.js";
export * as aiCostOverview from "./finance/ai-cost-overview.js";
export * as financeIntegrity from "./finance/finance-integrity.js";

export * as businessManagement from "./business-management.js";

export * from "./customer-notifications.js";

export * as businessConnections from "./business-connections.js";

export * as providerConnections from "./provider-connections.js";

export { hasAsciiControlCharacters } from "./control-characters.js";

export * as adDrafts from "./ad-drafts.js";

export * as googlePlaces from "./google-places.js";

export * as googleAdsValidation from "./google-ads-validation.js";

export * as tiktokDirect from "./tiktok-direct.js";

export * as metaAdsDraft from "./meta-ads-draft.js";
export * as whatsappInbox from "./whatsapp-inbox.js";

export * as discoveryCategories from "./discovery-categories.js";

export * as appointmentMessaging from "./appointment-messaging.js";

export {
  assistantServiceMatchInput,
  assistantServiceMatches,
  askAssistantServiceMatch,
} from "./assistant/assistant-service-match.js";
export * from "./daily-workspace.js";
export * as productOrders from "./product-orders.js";

export * as salonImport from "./salon-import.js";
export * as businessWeek from "./business-week.js";
export * from "./customer-formulas.js";

export * from "./material-corrections.js";
export * from "./material-correction-review.js";

export * from "./visual-findings.js";
export * from "./desired-look-comparison.js";
export * from "./desired-look-read.js";
export * from "./visual-expert-review.js";

export * from "./visual-report-read.js";
export * from "./visual-progress-comparison.js";
export * from "./visual-expert-read.js";
export * from "./visual-readiness.js";
export * from "./visual-session-scope.js";
export * from "./visual-session-guard.js";
export * from "./visual-upload-consent.js";
export * from "./visual-admission.js";
export * from "./visual-photo-preparation.js";
export * from "./visual-history-read.js";

export * from "./visual-self-analysis.js";

export * from "./visual-permission-center.js";

export * from "./new-product-draft.js";

export * from "./desired-look-write.js";

export * from "./supply-count.js";
export * from "./opening-confirmation.js";

export { todayIso, bookingDateError } from "./calendar-date.js";
export * as privateCare from "./private-care.js";

export { retailBarcode } from "./retail-barcode.js";
