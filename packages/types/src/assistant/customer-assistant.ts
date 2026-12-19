import type { PassportEntry } from "../passport-page.js";
import type { CareSuggestion } from "./assistant-care-suggestions.js";
import { hasAsciiControlCharacters } from "../control-characters.js";
import type { MvpApiClient } from "../mvp-client.js";
import { object, resourceId } from "../finance/financial-cash.js";
import { parsePublishedShareService } from "../published-share-service.js";
import {
  createAssistantClient,
  type AssistantResponse,
} from "./assistant-client.js";
import { assistantCanAsk } from "./assistant-prompts.js";
import { allowedResultTool } from "./assistant-result-routing.js";
import { beautyContextView } from "./beauty-assistant-results.js";
import { careSuggestions } from "./assistant-care-suggestions.js";
import { completedServiceHistory } from "./assistant-service-history.js";
export const questions = {
  "Bakım tercihlerim": "beauty_dna.context",
  "Sonraki hizmet önerim": "prediction.next_service",
  "Bakım zamanı önerim": "prediction.maintenance_window",
  "Hizmet geçmişim": "customer.service_history",
} as const;
export type Question = keyof typeof questions;
export type BusinessChoice = {
  businessId: string;
  name: string;
  timezone: string;
};
const label = (v: unknown): v is string =>
  typeof v === "string" &&
  !!v.trim() &&
  v.length <= 500 &&
  !hasAsciiControlCharacters(v);
export function parseChoices(raw: unknown, actorId: string): BusinessChoice[] {
  const r = object(raw);
  if (
    !resourceId(actorId) ||
    r.actorId !== actorId ||
    !Array.isArray(r.items) ||
    r.items.length > 100
  )
    throw new Error("Assistant scope mismatch");
  const seen = new Set<string>();
  return r.items.map((v) => {
    const x = object(v);
    if (
      !resourceId(x.businessId) ||
      seen.has(x.businessId) ||
      !label(x.name) ||
      !label(x.timezone)
    )
      throw new Error("Invalid assistant business");
    new Intl.DateTimeFormat("tr-TR", { timeZone: x.timezone });
    seen.add(x.businessId);
    return { businessId: x.businessId, name: x.name, timezone: x.timezone };
  });
}
export async function readChoices(
  api: Pick<MvpApiClient, "request">,
  actorId: string,
) {
  return parseChoices(
    await api.request<unknown>("/mvp/v1/customer/assistant-businesses"),
    actorId,
  );
}
export async function ask(
  api: MvpApiClient,
  businessId: string,
  question: Question,
  session: AssistantResponse | null,
) {
  if (
    !Object.prototype.hasOwnProperty.call(questions, question) ||
    !assistantCanAsk(session)
  )
    throw new Error("Assistant question unavailable");
  const client = createAssistantClient(api, businessId);
  const current = session ?? (await client.start("CUSTOMER_BEAUTY"));
  if (!assistantCanAsk(current)) return current;
  return client.ask(current.sessionId, question);
}
export function view(
  response: AssistantResponse,
  question: Question,
  now: number,
) {
  const tool = allowedResultTool("CUSTOMER_BEAUTY", response);
  if (
    !Object.prototype.hasOwnProperty.call(questions, question) ||
    tool !== questions[question]
  )
    return { kind: "unavailable" as const };
  if (tool === "beauty_dna.context")
    return {
      kind: "preferences" as const,
      ...beautyContextView(response.result),
    };
  if (tool === "customer.service_history")
    return {
      kind: "history" as const,
      ...completedServiceHistory(response.result),
    };
  return {
    kind: "suggestions" as const,
    items: careSuggestions(response.result, now).filter((x) =>
      tool === "prediction.next_service"
        ? x.kind === "service"
        : x.kind === "maintenance",
    ),
  };
}
export async function readSuggestedService(
  api: Pick<MvpApiClient, "request">,
  businessId: string,
  serviceId: string,
) {
  if (!resourceId(businessId) || !resourceId(serviceId))
    throw new Error("Invalid service scope");
  const target = { businessId, serviceId };
  const published = parsePublishedShareService(
    await api.request<unknown>(
      "/discovery/shared-service?" + new URLSearchParams(target),
    ),
    target,
  );
  if (!published) throw new Error("Publication unavailable");
  return published;
}

export async function readBookableSuggestion(
  api: Pick<MvpApiClient, "request">,
  businessId: string,
  suggestion: Pick<CareSuggestion, "serviceId" | "expiresAt">,
  now = Date.now,
) {
  const expiresAt = Date.parse(suggestion.expiresAt);
  if (
    !suggestion.serviceId ||
    !Number.isFinite(expiresAt) ||
    expiresAt <= now()
  )
    return null;
  const publication = await readSuggestedService(
    api,
    businessId,
    suggestion.serviceId,
  );
  if (
    expiresAt <= now() ||
    !publication.locations.length ||
    !publication.professionals.length
  )
    return null;
  return publication;
}

// Only reference loaded, completed single-service visits. Never infer the
// treatment, outcome or pricing from a combined visit or another tenant.
export function suggestionHistory(
  passport: readonly PassportEntry[],
  businessId: string,
  suggestion: Pick<CareSuggestion, "serviceId" | "expiresAt">,
  now: number,
) {
  const expiry = Date.parse(suggestion.expiresAt);
  if (
    !resourceId(businessId) ||
    !suggestion.serviceId ||
    !resourceId(suggestion.serviceId) ||
    !Number.isFinite(now) ||
    !Number.isFinite(expiry) ||
    expiry <= now
  )
    return null;
  const visits = new Map<string, PassportEntry>();
  let latest: PassportEntry | undefined;
  let newest = -Infinity;
  for (const entry of passport) {
    const visit = entry.appointment;
    if (
      entry.businessId !== businessId ||
      !visit ||
      visit.combinedVisit ||
      visit.serviceId !== suggestion.serviceId ||
      !visit.completedAt ||
      !resourceId(entry.appointmentId) ||
      !label(visit.service.name)
    )
      continue;
    const start = Date.parse(visit.startsAt);
    const end = Date.parse(visit.completedAt);
    if (
      !Number.isFinite(start) ||
      !Number.isFinite(end) ||
      start > end ||
      end > now
    )
      continue;
    if (visits.has(entry.appointmentId)) return null;
    visits.set(entry.appointmentId, entry);
    if (end > newest) {
      latest = entry;
      newest = end;
    }
  }
  if (!latest?.appointment) return null;
  return {
    name: latest.appointment.service.name.trim(),
    lastVisit: latest.appointment.startsAt,
    count: visits.size,
    reconsider: latest.satisfaction?.outcome === "UNSATISFIED",
  };
}
