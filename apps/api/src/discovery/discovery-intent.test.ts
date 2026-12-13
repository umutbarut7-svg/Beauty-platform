import { expect, it } from "vitest";
import { intentToSearchQuery } from "./discovery-intent.js";

it("preserves matching criteria without forwarding caller-provided identities", () => {
  const criteria = {
    query: "balayage",
    serviceId: "service-a",
    serviceTypeId: "colour",
    professionalSkill: "balayage",
    verifiedResultSkill: "BALAYAGE",
    city: "Istanbul",
    countryCode: "TR",
    currency: "TRY",
    maxPrice: 500,
    verifiedOnly: true,
    availableFrom: "2026-12-05T10:00:00Z",
    availableTo: "2026-12-05T12:00:00Z",
  };
  expect(
    intentToSearchQuery({
      ...criteria,
      source: "TEXT",
      userId: "other-user",
      customerId: "other-customer",
    }),
  ).toEqual(criteria);
});
