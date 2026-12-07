import type { MvpApiClient } from "@beauty-platform/types";

export type AssistantKind =
  | "BUSINESS_GROWTH"
  | "CUSTOMER_BEAUTY"
  | "PROFESSIONAL_COPILOT";

export type AssistantResponse = {
  sessionId: string;
  status: string;
  message: string;
  intent: string;
  question: { field: string; questionKey: string } | null;
  pendingAction: { actionId: string; summary: string; expiresAt: string } | null;
  result: unknown;
  meta: { noMatch: boolean; capability?: "AVAILABLE" | "NOT_AVAILABLE" };
};

const idPattern = /^[A-Za-z0-9_-]{1,64}$/;
function checkedId(value: string) {
  if (!idPattern.test(value)) throw new Error("Invalid assistant scope");
  return value;
}

export function createAssistantClient(api: MvpApiClient, businessId: string) {
  const path = `/businesses/${checkedId(businessId)}/ai/sessions`;
  return {
    start(kind: AssistantKind) {
      return api.request<AssistantResponse>(path, "POST", {
        agentType: kind, source: "TEXT",
      });
    },
    ask(sessionId: string, content: string) {
      const message = content.trim();
      if (!message || message.length > 2000) throw new Error("Invalid assistant message");
      return api.request<AssistantResponse>(
        `${path}/${checkedId(sessionId)}/messages`, "POST",
        { source: "TEXT", content: message },
      );
    },
    get(sessionId: string) {
      return api.request<AssistantResponse>(`${path}/${checkedId(sessionId)}`);
    },
  };
}

// No confirm, write-tool selection or automatic retries are exposed here.
// Server authorization remains authoritative. UI must stop on pendingAction,
// handle terminal sessions, and render only approved result fields.
