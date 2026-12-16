import type { AssistantKind, AssistantResponse } from "./assistant-client.js";

const tools = {
  CUSTOMER_BEAUTY: [
    "discovery.search",
    "beauty_dna.context",
    "prediction.next_service",
    "prediction.maintenance_window",
    "customer.service_history",
  ],
  PROFESSIONAL_COPILOT: [
    "professional_intelligence.context",
    "professional_intelligence.timeline",
  ],
  BUSINESS_GROWTH: [
    "inventory.low_stock",
    "financial.forecast_summary",
    "financial.daily_close_status",
    "growth.completed_booking_summary",
    "business_intelligence.insights",
    "business_intelligence.opportunities",
    "business_intelligence.recommendations",
    "marketplace.demand",
    "marketplace.capacity",
  ],
} as const;
export type AssistantResultTool = (typeof tools)[AssistantKind][number];

// Presentation allowlist only; never substitutes for server authorization.
export function allowedResultTool(
  kind: AssistantKind,
  response: AssistantResponse,
): AssistantResultTool | null {
  if (
    response.status !== "COMPLETED" ||
    response.pendingAction ||
    response.meta.noMatch ||
    response.meta.capability === "NOT_AVAILABLE" ||
    response.result == null ||
    typeof response.resultTool !== "string"
  )
    return null;
  const allowed: readonly string[] = tools[kind];
  return allowed.includes(response.resultTool)
    ? (response.resultTool as AssistantResultTool)
    : null;
}
