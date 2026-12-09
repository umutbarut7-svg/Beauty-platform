import { describe, expect, it } from "vitest";
import { parseAssistantResponse, type AssistantKind } from "./assistant-client";
import { allowedResultTool } from "./assistant-result-routing";

const base = {
  sessionId: "session_1",
  status: "COMPLETED",
  intent: "BUSINESS_INSIGHT",
  message: "Request completed",
  question: null,
  pendingAction: null,
  result: [{ example: true }],
  resultTool: "business_intelligence.insights",
  meta: { noMatch: false },
};
describe("assistant response boundary", () => {
  it("accepts a matching completed response", () => {
    expect(parseAssistantResponse(base, "session_1").result).toEqual(
      base.result,
    );
  });
  it.each([
    null,
    [],
    {},
    { ...base, status: "INVALID" },
    { ...base, intent: "INVALID" },
    { ...base, sessionId: "../other" },
    { ...base, meta: null },
    { ...base, meta: { noMatch: "false" } },
    { ...base, question: {} },
    { ...base, pendingAction: {} },
    { ...base, resultTool: "../secret" },
    { ...base, status: "NEEDS_CONFIRMATION" },
    { ...base, message: "x".repeat(4001) },
  ])("rejects malformed response %#", (input) => {
    expect(() => parseAssistantResponse(input)).toThrow(
      "Invalid assistant response",
    );
  });
  it("rejects a different session", () => {
    expect(() => parseAssistantResponse(base, "session_2")).toThrow();
  });
  it.each([
    "ACTIVE",
    "NEEDS_INFORMATION",
    "EXECUTING",
    "FAILED",
    "CANCELLED",
    "NO_MATCH",
  ])("suppresses results in %s", (status) => {
    const response = parseAssistantResponse({ ...base, status });
    expect(response.result).toBeNull();
    expect(response.resultTool).toBeUndefined();
  });
  it("suppresses pending confirmation results", () => {
    const response = parseAssistantResponse({
      ...base,
      status: "NEEDS_CONFIRMATION",
      pendingAction: {
        actionId: "action_1",
        summary: "Confirm",
        expiresAt: "2027-01-01T00:00:00Z",
      },
    });
    expect(response.result).toBeNull();
    expect(allowedResultTool("BUSINESS_GROWTH", response)).toBeNull();
  });
  it("suppresses no-match results", () => {
    expect(
      parseAssistantResponse({ ...base, meta: { noMatch: true } }).result,
    ).toBeNull();
  });
});
describe("assistant presentation allowlist", () => {
  const cases: [AssistantKind, string][] = [
    ["CUSTOMER_BEAUTY", "beauty_dna.context"],
    ["CUSTOMER_BEAUTY", "prediction.next_service"],
    ["CUSTOMER_BEAUTY", "prediction.maintenance_window"],
    ["CUSTOMER_BEAUTY", "customer.service_history"],
    ["PROFESSIONAL_COPILOT", "professional_intelligence.context"],
    ["PROFESSIONAL_COPILOT", "professional_intelligence.timeline"],
    ["BUSINESS_GROWTH", "business_intelligence.insights"],
    ["BUSINESS_GROWTH", "business_intelligence.opportunities"],
    ["BUSINESS_GROWTH", "business_intelligence.recommendations"],
    ["BUSINESS_GROWTH", "marketplace.demand"],
    ["BUSINESS_GROWTH", "marketplace.capacity"],
  ];
  const kinds: AssistantKind[] = [
    "CUSTOMER_BEAUTY",
    "PROFESSIONAL_COPILOT",
    "BUSINESS_GROWTH",
  ];
  it.each(cases)(
    "allows %s to render %s only in its own panel",
    (owner, tool) => {
      const response = parseAssistantResponse({ ...base, resultTool: tool });
      for (const kind of kinds)
        expect(allowedResultTool(kind, response)).toBe(
          kind === owner ? tool : null,
        );
    },
  );
  it.each([undefined, "booking.create", "unknown.tool"])(
    "rejects unapproved tool %s",
    (resultTool) => {
      expect(
        allowedResultTool(
          "BUSINESS_GROWTH",
          parseAssistantResponse({ ...base, resultTool }),
        ),
      ).toBeNull();
    },
  );
  it("rejects unavailable capability", () => {
    expect(
      allowedResultTool(
        "BUSINESS_GROWTH",
        parseAssistantResponse({
          ...base,
          meta: { noMatch: false, capability: "NOT_AVAILABLE" },
        }),
      ),
    ).toBeNull();
  });
  it("rejects missing result", () => {
    expect(
      allowedResultTool(
        "BUSINESS_GROWTH",
        parseAssistantResponse({ ...base, result: null }),
      ),
    ).toBeNull();
  });
});
