import { describe, it, expect, vi } from "vitest";
import { assistantCanAsk, assistantPrompts } from "./assistant-prompts.js";
import {
  parseAssistantResponse,
  createAssistantClient,
} from "./assistant-client.js";
import { allowedResultTool } from "./assistant-result-routing.js";
const base = {
  sessionId: "s",
  status: "ACTIVE",
  intent: "UNKNOWN",
  message: "Started",
  question: null,
  pendingAction: null,
  result: null,
  meta: { noMatch: false },
};
describe("shared assistant panels", () => {
  it("does not continue after terminal or unavailable response", () => {
    expect(assistantCanAsk(parseAssistantResponse(base))).toBe(true);
    expect(
      assistantCanAsk(
        parseAssistantResponse({
          ...base,
          meta: { noMatch: false, capability: "NOT_AVAILABLE" },
        }),
      ),
    ).toBe(false);
    expect(
      assistantCanAsk(parseAssistantResponse({ ...base, status: "COMPLETED" })),
    ).toBe(false);
  });
  it("never routes a foreign or unapproved result", () => {
    const r = parseAssistantResponse({
      ...base,
      status: "COMPLETED",
      resultTool: "professional_intelligence.context",
      result: { skills: [] },
    });
    expect(allowedResultTool("BUSINESS_GROWTH", r)).toBeNull();
    expect(allowedResultTool("PROFESSIONAL_COPILOT", r)).toBe(
      "professional_intelligence.context",
    );
  });
  it("sends only text and never client-selected tools or subject IDs", async () => {
    const request = vi.fn().mockResolvedValue(base);
    const client = createAssistantClient({ request } as never, "b");
    await client.start("CUSTOMER_BEAUTY");
    await client.ask("s", assistantPrompts.CUSTOMER_BEAUTY[0]!);
    expect(request.mock.calls).toEqual([
      [
        "/businesses/b/ai/sessions",
        "POST",
        { agentType: "CUSTOMER_BEAUTY", source: "TEXT" },
      ],
      [
        "/businesses/b/ai/sessions/s/messages",
        "POST",
        { source: "TEXT", content: "Bakım tercihlerim" },
      ],
    ]);
  });
});
