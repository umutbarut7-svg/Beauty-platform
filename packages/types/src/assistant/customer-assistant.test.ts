import { describe, it, expect, vi } from "vitest";
import {
  parseChoices,
  view,
  ask,
  readSuggestedService,
} from "./customer-assistant.js";
import type { AssistantResponse } from "./assistant-client.js";
const base: AssistantResponse = {
  sessionId: "s",
  status: "COMPLETED",
  intent: "BEAUTY_ADVICE",
  message: "ok",
  question: null,
  pendingAction: null,
  resultTool: "customer.service_history",
  result: [
    {
      id: "a",
      serviceId: "svc",
      status: "COMPLETED",
      startsAt: "2026-12-01T10:00:00Z",
    },
  ],
  meta: { noMatch: false },
};
describe("customer assistant web", () => {
  it("rejects foreign and ambiguous business choices", () => {
    const item = {
      businessId: "b",
      name: "Salon",
      timezone: "Europe/Istanbul",
    };
    expect(parseChoices({ actorId: "u", items: [item] }, "u")).toEqual([item]);
    expect(() =>
      parseChoices({ actorId: "other", items: [item] }, "u"),
    ).toThrow();
    expect(() =>
      parseChoices({ actorId: "u", items: [item, item] }, "u"),
    ).toThrow();
  });
  it("renders only the requested completed customer tool", () => {
    expect(view(base, "Hizmet geçmişim", Date.now())).toMatchObject({
      kind: "history",
      state: "available",
    });
    expect(view(base, "Bakım tercihlerim", Date.now())).toEqual({
      kind: "unavailable",
    });
    expect(
      view({ ...base, meta: { noMatch: true } }, "Hizmet geçmişim", Date.now()),
    ).toEqual({ kind: "unavailable" });
  });
  it("sends no subject ids or confirmation and rejects arbitrary question", async () => {
    const request = vi
      .fn()
      .mockResolvedValueOnce({
        ...base,
        status: "ACTIVE",
        result: null,
        resultTool: undefined,
      })
      .mockResolvedValueOnce(base);
    await expect(
      ask({ request } as never, "b", "Hizmet geçmişim", null),
    ).resolves.toMatchObject({ status: "COMPLETED" });
    expect(request.mock.calls).toEqual([
      [
        "/businesses/b/ai/sessions",
        "POST",
        { agentType: "CUSTOMER_BEAUTY", source: "TEXT" },
      ],
      [
        "/businesses/b/ai/sessions/s/messages",
        "POST",
        { source: "TEXT", content: "Hizmet geçmişim" },
      ],
    ]);
    await expect(
      ask({ request } as never, "b", "cancel" as never, null),
    ).rejects.toThrow();
    expect(request).toHaveBeenCalledTimes(2);
  });
  it("rejects wrong published suggestion scope", async () => {
    const request = vi
      .fn()
      .mockResolvedValue({ business: { id: "other" }, service: { id: "svc" } });
    await expect(readSuggestedService({ request }, "b", "svc")).rejects.toThrow(
      "Publication",
    );
  });
});
