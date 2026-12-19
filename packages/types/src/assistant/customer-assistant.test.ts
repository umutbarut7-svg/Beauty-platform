import { careSuggestions } from "./assistant-care-suggestions.js";
import { describe, it, expect, vi } from "vitest";
import {
  parseChoices,
  suggestionHistory,
  view,
  ask,
  readSuggestedService,
  readBookableSuggestion,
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
  it("opens only a current suggestion with a published branch and professional", async () => {
    const expiresAt = "2026-12-12T12:00:00.000Z";
    const expires = Date.parse(expiresAt);
    const suggestion = {
      kind: "service",
      serviceId: "svc",
      expiresAt,
    } as const;
    const publication = {
      business: { id: "b", name: "Salon", timezone: "Europe/Istanbul" },
      service: {
        id: "svc",
        name: "Bakım",
        price: "100",
        currency: "TRY",
        durationMinutes: 30,
      },
      locations: [{ id: "loc", name: "Şube" }],
      professionals: [
        { id: "p", displayName: "Uzman", price: "100", durationMinutes: 30 },
      ],
    };
    const request = vi.fn().mockResolvedValue(publication);
    await expect(
      readBookableSuggestion({ request }, "b", suggestion, () => expires),
    ).resolves.toBeNull();
    expect(request).not.toHaveBeenCalled();

    const beforeExpiry = () => expires - 1;
    await expect(
      readBookableSuggestion({ request }, "b", suggestion, beforeExpiry),
    ).resolves.toEqual(publication);
    expect(request).toHaveBeenLastCalledWith(
      "/discovery/shared-service?businessId=b&serviceId=svc",
    );

    const clock = vi
      .fn()
      .mockReturnValueOnce(expires - 1)
      .mockReturnValueOnce(expires);
    await expect(
      readBookableSuggestion({ request }, "b", suggestion, clock),
    ).resolves.toBeNull();
    request.mockResolvedValueOnce({ ...publication, locations: [] });
    await expect(
      readBookableSuggestion({ request }, "b", suggestion, beforeExpiry),
    ).resolves.toBeNull();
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

describe("personalized service history", () => {
  const suggestion = { serviceId: "svc", expiresAt: "2027-01-01T12:00:00Z" };
  const now = Date.parse("2026-12-16T12:00:00Z");
  const entry = {
    id: "r",
    businessId: "b",
    appointmentId: "a",
    summary: "private",
    createdAt: "2026-12-12T15:00:00Z",
    satisfaction: { outcome: "UNSATISFIED" },
    appointment: {
      startsAt: "2026-12-12T12:00:00Z",
      completedAt: "2026-12-12T14:00:00Z",
      serviceId: "svc",
      service: { name: "Bakım" },
      business: { name: "Salon" },
    },
  };
  it("keeps only completed matching visits and avoids promoting a disappointing last visit", () => {
    expect(
      suggestionHistory(
        [
          { ...entry, businessId: "other" },
          {
            ...entry,
            appointment: { ...entry.appointment, combinedVisit: true },
          },
          {
            ...entry,
            appointment: { ...entry.appointment, serviceId: "other" },
          },
          {
            ...entry,
            appointment: { ...entry.appointment, completedAt: null },
          },
          entry,
        ],
        "b",
        suggestion,
        now,
      ),
    ).toEqual({
      name: "Bakım",
      count: 1,
      lastVisit: entry.appointment.startsAt,
      reconsider: true,
    });
    expect(suggestionHistory([entry, entry], "b", suggestion, now)).toBeNull();
    expect(
      suggestionHistory(
        [entry],
        "b",
        suggestion,
        Date.parse(suggestion.expiresAt),
      ),
    ).toBeNull();
  });
  it("ends booking eligibility at the earlier of maintenance and prediction expiry", () => {
    const windowEnd = "2026-12-20T12:00:00Z";
    const row = {
      status: "ACTIVE",
      predictionType: "MAINTENANCE_REFRESH_NEED",
      validFrom: entry.createdAt,
      expiresAt: suggestion.expiresAt,
      predictedValue: {
        windowStart: "2026-12-17T12:00:00Z",
        windowEnd,
        serviceId: "svc",
      },
    };
    expect(careSuggestions(row, now)[0]?.expiresAt).toBe(windowEnd);
    expect(careSuggestions(row, Date.parse(windowEnd))).toEqual([]);
    const expiresAt = "2026-12-18T12:00:00Z";
    expect(careSuggestions({ ...row, expiresAt }, now)[0]).toMatchObject({
      windowEnd: expiresAt,
      expiresAt,
    });
  });
});
