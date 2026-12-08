import { describe, expect, it } from "vitest";
import { customerAssistantHistoryScope } from "./customer-assistant-history-scope.js";

describe("customer assistant history scope", () => {
  const now = new Date("2026-12-08T00:00:00Z");

  it("requires the original booking user and active linked CRM customer", () => {
    expect(customerAssistantHistoryScope("a", "crm", "user", now)).toEqual({
      businessId: "a",
      businessCustomerId: "crm",
      status: "COMPLETED",
      startsAt: { lte: now },
      customer: { userId: "user" },
      businessCustomer: {
        businessId: "a",
        archivedAt: null,
        mergedIntoId: null,
        userCustomer: { userId: "user" },
      },
    });
  });

  it.each([
    ["", "crm", "user"],
    ["a", "", "user"],
    ["a", "crm", " "],
  ])("rejects an empty identity component", (business, customer, user) => {
    expect(() =>
      customerAssistantHistoryScope(business, customer, user, now),
    ).toThrow(RangeError);
  });

  it("rejects an invalid as-of date", () => {
    expect(() =>
      customerAssistantHistoryScope("a", "crm", "user", new Date(NaN)),
    ).toThrow(RangeError);
  });
});
