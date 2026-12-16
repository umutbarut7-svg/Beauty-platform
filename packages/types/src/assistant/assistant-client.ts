import {
  serviceMatchRequest,
  type ServiceMatchInput,
} from "../service-match.js";
import type { MvpApiClient } from "../mvp-client.js";

export type AssistantKind =
  "BUSINESS_GROWTH" | "CUSTOMER_BEAUTY" | "PROFESSIONAL_COPILOT";

export type AssistantResponse = {
  sessionId: string;
  status: string;
  message: string;
  intent: string;
  question: { field: string; questionKey: string } | null;
  pendingAction: {
    actionId: string;
    summary: string;
    expiresAt: string;
  } | null;
  result: unknown;
  resultTool?: string;
  meta: { noMatch: boolean; capability?: "AVAILABLE" | "NOT_AVAILABLE" };
};

const idPattern = /^[A-Za-z0-9_-]{1,64}$/;
function checkedId(value: string) {
  if (!idPattern.test(value)) throw new Error("Invalid assistant scope");
  return value;
}

const statuses = new Set([
  "ACTIVE",
  "NEEDS_INFORMATION",
  "NEEDS_CONFIRMATION",
  "EXECUTING",
  "COMPLETED",
  "FAILED",
  "CANCELLED",
  "NO_MATCH",
]);
const intents = new Set([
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
]);
function record(v: unknown): Record<string, unknown> | null {
  return v !== null && typeof v === "object" && !Array.isArray(v)
    ? (v as Record<string, unknown>)
    : null;
}
function bounded(v: unknown, max: number): v is string {
  return typeof v === "string" && v.length > 0 && v.length <= max;
}
export function parseAssistantResponse(
  input: unknown,
  expectedSession?: string,
): AssistantResponse {
  const r = record(input);
  const invalid = () => new Error("Invalid assistant response");
  if (
    !r ||
    !bounded(r.sessionId, 64) ||
    !idPattern.test(r.sessionId) ||
    (expectedSession !== undefined && r.sessionId !== expectedSession) ||
    typeof r.status !== "string" ||
    !statuses.has(r.status) ||
    typeof r.intent !== "string" ||
    !intents.has(r.intent) ||
    !bounded(r.message, 4000)
  )
    throw invalid();
  const meta = record(r.meta);
  if (
    !meta ||
    typeof meta.noMatch !== "boolean" ||
    (meta.capability !== undefined &&
      meta.capability !== "AVAILABLE" &&
      meta.capability !== "NOT_AVAILABLE")
  )
    throw invalid();
  let question: AssistantResponse["question"] = null;
  if (r.question !== null) {
    const q = record(r.question);
    if (!q || !bounded(q.field, 128) || !bounded(q.questionKey, 256))
      throw invalid();
    question = { field: q.field, questionKey: q.questionKey };
  }
  let pendingAction: AssistantResponse["pendingAction"] = null;
  if (r.pendingAction !== null) {
    const p = record(r.pendingAction);
    if (
      !p ||
      !bounded(p.actionId, 64) ||
      !idPattern.test(p.actionId) ||
      !bounded(p.summary, 4000) ||
      !bounded(p.expiresAt, 64) ||
      !Number.isFinite(Date.parse(p.expiresAt))
    )
      throw invalid();
    pendingAction = {
      actionId: p.actionId,
      summary: p.summary,
      expiresAt: p.expiresAt,
    };
  }
  if (r.status === "NEEDS_CONFIRMATION" && !pendingAction) throw invalid();
  if (
    r.resultTool !== undefined &&
    (typeof r.resultTool !== "string" ||
      !/^[a-z_]+\.[a-z_]+$/.test(r.resultTool) ||
      r.resultTool.length > 80)
  )
    throw invalid();
  return {
    sessionId: r.sessionId,
    status: r.status,
    intent: r.intent,
    message: r.message,
    question,
    pendingAction,
    resultTool:
      r.status === "COMPLETED" && !pendingAction && !meta.noMatch
        ? (r.resultTool as string | undefined)
        : undefined,
    result:
      r.status === "COMPLETED" && !pendingAction && !meta.noMatch
        ? (r.result ?? null)
        : null,
    meta: {
      noMatch: meta.noMatch,
      capability: meta.capability as AssistantResponse["meta"]["capability"],
    },
  };
}

export function createAssistantClient(api: MvpApiClient, businessId: string) {
  const path = `/businesses/${checkedId(businessId)}/ai/sessions`;
  return {
    start(kind: AssistantKind) {
      return api
        .request<unknown>(path, "POST", {
          agentType: kind,
          source: "TEXT",
        })
        .then((value) => parseAssistantResponse(value));
    },
    ask(sessionId: string, content: string) {
      const message = content.trim();
      if (!message || message.length > 2000)
        throw new Error("Invalid assistant message");
      return api
        .request<unknown>(`${path}/${checkedId(sessionId)}/messages`, "POST", {
          source: "TEXT",
          content: message,
        })
        .then((value) => parseAssistantResponse(value, sessionId));
    },
    searchServices(sessionId: string, input: ServiceMatchInput) {
      const match = serviceMatchRequest(input);
      return api
        .request<unknown>(`${path}/${checkedId(sessionId)}/messages`, "POST", {
          source: "TEXT",
          content: "Hizmet bul: " + match.service,
          intent: "DISCOVER_SERVICE",
          requestedTool: "discovery.search",
          arguments: {
            service: match.service,
            ...(match.city ? { city: match.city } : {}),
            verifiedOnly: match.verifiedOnly,
            entityType: match.entityType,
            sort: match.sort,
            limit: match.limit,
          },
        })
        .then((value) => parseAssistantResponse(value, sessionId));
    },
    get(sessionId: string) {
      return api
        .request<unknown>(`${path}/${checkedId(sessionId)}`)
        .then((value) => parseAssistantResponse(value, sessionId));
    },
  };
}

// No confirm, write-tool selection or automatic retries are exposed here.
// Server authorization remains authoritative. UI must stop on pendingAction,
// handle terminal sessions, and render only approved result fields.
