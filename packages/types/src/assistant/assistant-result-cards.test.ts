import { describe, expect, it } from "vitest";
import { businessGuidanceCards } from "./assistant-result-cards.js";

describe("business assistant guidance", () => {
  const observedAt = "2026-12-12T10:00:00.000Z";
  const metadata = { confidence: "0.56", observedAt };

  it("projects current engine categories without leaking evidence or constraints", () => {
    expect(
      businessGuidanceCards(
        [
          {
            recommendationType: "FILL_UNUSED_CAPACITY",
            ...metadata,
            businessId: "private-business",
            evidence: { customerId: "private-customer" },
            constraints: ["private constraint"],
          },
        ],
        "recommendation",
      ),
    ).toEqual([
      {
        title: "Boş saatleri değerlendirin",
        destination: "appointments",
        guidance:
          "Bir zaman aralığı ve hizmet seçin. Kampanya oluşturmadan önce kapasiteyi ve maliyeti kontrol edin.",
        observedAt,
      },
    ]);
  });

  it("rejects unknown, mistyped and invalid results", () => {
    expect(
      businessGuidanceCards(
        [
          { recommendationType: "UNKNOWN_SIGNAL", ...metadata },
          { opportunityType: "UNUSED_CAPACITY", ...metadata },
          { recommendationType: "REDUCE_NO_SHOWS", ...metadata, confidence: 2 },
          {
            recommendationType: "IMPROVE_REPEAT_BOOKINGS",
            ...metadata,
            observedAt: "invalid",
          },
          {
            recommendationType: "REDUCE_NO_SHOWS",
            insightType: "BOOKING_DEMAND_INCREASING",
            ...metadata,
          },
        ],
        "recommendation",
      ),
    ).toEqual([]);
  });
});
