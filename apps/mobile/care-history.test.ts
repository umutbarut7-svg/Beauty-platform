import { expect, it } from "vitest";
import { earlierVisits } from "./care-history";
function visit(n: number, businessId = "b", serviceId = "s") {
  const startsAt = new Date(1000 * n).toISOString();
  return {
    id: "r" + n,
    appointmentId: "a" + n,
    businessId,
    summary: "fixture",
    satisfaction: null,
    createdAt: startsAt,
    appointment: {
      serviceId,
      startsAt,
      completedAt: startsAt,
      service: { name: "Bakım" },
      business: { name: "Salon" },
    },
  };
}
it("links the closest older loaded visit without changing page order", () => {
  const items = [visit(3), visit(1), visit(2)];
  const earlier = earlierVisits(items);
  expect(earlier.get("r3")).toBe(items[2]);
  expect(earlier.get("r2")).toBe(items[1]);
  expect(items[0]?.id).toBe("r3");
});
it("keeps similarly named services, combined visits and businesses separate", () => {
  const combined = visit(4);
  expect(
    earlierVisits([
      visit(1),
      visit(2, "other"),
      visit(3, "b", "other"),
      {
        ...combined,
        appointment: { ...combined.appointment, combinedVisit: true },
      },
    ]).size,
  ).toBe(0);
});
