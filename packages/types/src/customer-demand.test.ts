import { describe, it, expect, vi } from "vitest";
import {
  prepareDemand,
  checkDemandSelection,
  parseDemands,
  parseDemandMatches,
  stopDemand,
} from "./customer-demand.js";
describe("customer demand", () => {
  it("requires explicit consent, notification opt-in separate", () => {
    expect(prepareDemand("Saç bakımı", "İstanbul", true, false)).toEqual({
      service: "Saç bakımı",
      city: "İstanbul",
      consent: true,
      notifyInApp: false,
    });
    expect(() => prepareDemand("Saç", "İstanbul", false, true)).toThrow();
  });
  it("rejects duplicated demand IDs and inconsistent match status", () => {
    const row = {
      id: "d",
      service: "Care",
      city: "City",
      resultSkill: "SERVICE_ONLY",
      status: "PENDING",
    };
    expect(() => parseDemands([row, row])).toThrow();
    expect(() =>
      parseDemandMatches({ id: "other", status: "PENDING", items: [] }, "d"),
    ).toThrow();
    expect(() =>
      parseDemandMatches(
        { id: "d", status: "OPTIONS_AVAILABLE", items: [] },
        "d",
      ),
    ).toThrow();
  });
  it("retains the saved city and rejects ambiguous legacy match locations", async () => {
    const service = {
      id: "s",
      name: "Care",
      price: "100",
      currency: "TRY",
      durationMinutes: 30,
    };
    const match = {
      businessId: "b",
      name: "Salon",
      verified: true,
      city: "İstanbul",
      services: [service],
    };
    const result = { id: "d", status: "OPTIONS_AVAILABLE", items: [match] };
    const request = vi
      .fn()
      .mockResolvedValueOnce({ ...result, city: "ISTANBUL" })
      .mockResolvedValueOnce(result)
      .mockResolvedValueOnce({
        ...result,
        items: [match, { ...match, businessId: "b2", city: "Kocaeli" }],
      });
    await expect(checkDemandSelection({ request }, "d")).resolves.toEqual({
      city: "ISTANBUL",
      items: [match],
    });
    await expect(checkDemandSelection({ request }, "d")).resolves.toEqual({
      city: "İstanbul",
      items: [match],
    });
    await expect(checkDemandSelection({ request }, "d")).rejects.toThrow(
      "şehri doğrulanamadı",
    );
  });
  it("requires exact withdrawal receipt", async () => {
    const request = vi.fn().mockResolvedValue({ id: "other", removed: true });
    await expect(stopDemand({ request }, "d", true)).rejects.toThrow("receipt");
  });
});
