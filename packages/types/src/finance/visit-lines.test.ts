import { expect, it } from "vitest";
import { parseTicket } from "./appointment-collection.js";
import { parseSaleTicket } from "./sales-ticket.js";

it("keeps service rows ahead of products in sale and collection receipts", () => {
  const scope = { businessId: "tenant", appointmentId: "visit" };
  const lines = Array.from({ length: 24 }, (_, i) => ({
    position: i + 1,
    kind: i < 4 ? "SERVICE" : "PRODUCT",
    label: "Item",
    referenceId: "id" + i,
    quantity: 1,
    returnedQuantity: 0,
    unitAmountMinor: "99",
  }));
  const ticket = { ...scope, id: "ticket", currency: "TRY", lines };
  const sale = () =>
    parseSaleTicket(ticket, scope.businessId, scope.appointmentId);
  const collection = () => parseTicket({ ticket }, scope, "TRY");
  expect(sale().lines).toHaveLength(24);
  expect(collection()?.lines).toHaveLength(24);
  lines[3]!.referenceId = "id0";
  expect(sale).toThrow();
  lines[3]!.referenceId = "id3";
  for (const index of [0, 2, 4, 23]) {
    const row = lines[index]!;
    const kind = row.kind;
    row.kind = kind === "SERVICE" ? "PRODUCT" : "SERVICE";
    expect(sale).toThrow();
    expect(collection).toThrow();
    row.kind = kind;
  }
  lines[1]!.quantity = 50;
  expect(sale().lines[1]?.quantity).toBe(50);
  expect(collection()?.lines[1]?.quantity).toBe(50);
  lines[1]!.quantity = 1000;
  expect(sale).toThrow();
  expect(collection).toThrow();
});
