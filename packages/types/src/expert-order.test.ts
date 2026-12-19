import { it, expect } from "vitest";
import { orderExperts } from "./service-match.js";
it("compares only verified candidates without modifying the appointment selection", () => {
  const experts = [
    { id: "a", price: "120.50", durationMinutes: 15 },
    { id: "b", price: "99.99", durationMinutes: 45 },
    { id: "c", price: "99.99", durationMinutes: 30 },
  ];
  expect(orderExperts(experts, "price").map((x) => x.id)).toEqual([
    "c",
    "b",
    "a",
  ]);
  expect(orderExperts(experts, "duration").map((x) => x.id)).toEqual([
    "a",
    "c",
    "b",
  ]);
  expect(orderExperts(experts, "default").map((x) => x.id)).toEqual([
    "a",
    "b",
    "c",
  ]);
});
