import { describe, expect, it } from "vitest";
import { assistantServiceMatches } from "./assistant-service-match.js";

const response = {
  provider: "DATABASE",
  fallbackUsed: false,
  nextCursor: null,
  meta: { noMatch: false, availabilityEvaluated: false },
  items: [
    {
      businessId: "business",
      name: "Test Studio",
      verified: true,
      city: "İstanbul",
      services: [
        {
          id: "haircut",
          name: "Saç kesimi",
          price: "1200",
          currency: "TRY",
          durationMinutes: 45,
        },
      ],
    },
  ],
};

describe("Assistant discovery booking handoff", () => {
  it("renders only results matching the current service request", () => {
    expect(
      assistantServiceMatches(response, "Hizmet bul: saç kesimi")?.items[0]
        ?.services[0]?.id,
    ).toBe("haircut");
    expect(assistantServiceMatches(response, "Hizmet bul: manikür")).toBeNull();
    expect(assistantServiceMatches(response, "Hizmet bul:")).toBeNull();
  });
});

it("rejects an unverified result for a verified-only request", () => {
  const request = {
    service: "Saç kesimi",
    city: "İstanbul",
    verifiedOnly: true,
  };
  expect(assistantServiceMatches(response, request)?.items).toHaveLength(1);
  const unverified = {
    ...response,
    items: [{ ...response.items[0], verified: false }],
  };
  expect(assistantServiceMatches(unverified, request)).toBeNull();
});
