import { describe, expect, it, vi } from "vitest";
import { parseCollection, parseTicket, writeCollection } from "./appointment-collection";
const scope = { businessId: "business", appointmentId: "booking" };
const item = { ...scope, id: "entry", currency: "TRY", method: "POS", amountMinor: "10000" };
describe("appointment collection boundary", () => {
  it("does not invent a payment method for legacy entries", () => {
    const result = parseCollection({ ...scope, currency: "TRY", remainingMinor: "2000", items: [{ ...item, method: null }] }, scope);
    expect(result.items[0]?.method).toBeNull();
  });
  it("rejects foreign appointment, duplicate and currency-mismatched receipts", () => {
    const base = { ...scope, currency: "TRY", remainingMinor: "0", items: [item] };
    expect(() => parseCollection({ ...base, appointmentId: "foreign" }, scope)).toThrow();
    expect(() => parseCollection({ ...base, items: [item, item] }, scope)).toThrow();
    expect(() => parseCollection({ ...base, items: [{ ...item, currency: "EUR" }] }, scope)).toThrow();
  });
  it("validates service/product lines without adding returned units as revenue", () => {
    const line = { position: 1, kind: "SERVICE", label: "Hizmet", quantity: 1, returnedQuantity: 0, unitAmountMinor: "10000" };
    const ticket = { ...scope, id: "ticket", currency: "TRY", lines: [line] };
    expect(parseTicket({ ticket }, scope, "TRY")?.lines).toHaveLength(1);
    expect(() => parseTicket({ ticket: { ...ticket, lines: [{ ...line, returnedQuantity: 2 }] } }, scope, "TRY")).toThrow();
  });
  it("sends exact explicit partial amount and request ID with no automatic retry", async () => {
    const command = { method: "POS" as const, amountMinor: "10000", requestId: "request-1" };
    const request = vi.fn().mockResolvedValueOnce(item).mockRejectedValueOnce(new Error("network"));
    await writeCollection({ request }, scope, command);
    await expect(writeCollection({ request }, scope, command)).rejects.toThrow("network");
    expect(request.mock.calls).toEqual([
      ["/businesses/business/financial/appointments/booking/collection", "POST", command],
      ["/businesses/business/financial/appointments/booking/collection", "POST", command],
    ]);
  });
});
