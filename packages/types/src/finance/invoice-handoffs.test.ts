import { expect, it, vi } from "vitest";
import {
  accountantCsv,
  read,
  recordIssued,
  type InvoiceHandoff,
} from "./invoice-handoffs.js";

const scope = { businessId: "salon", ticketId: "ticket" };
const draft: InvoiceHandoff = {
  ticketId: "ticket",
  currency: "TRY",
  totalMinor: "160",
  lines: [
    { title: '  =SUM(1, 2), "Hizmet"', quantity: 1, unitMinor: "100" },
    { title: "Ürün", quantity: 1, unitMinor: "60" },
  ],
  external: null,
  reconciliation: "PENDING",
  saleChanged: false,
};

it("reads the ticket-scoped envelope and rejects unexpected reconciliation", async () => {
  const request = vi.fn().mockResolvedValue({ handoff: draft });
  await expect(read({ request }, scope)).resolves.toEqual(draft);
  expect(request).toHaveBeenCalledWith(
    "/businesses/salon/financial/invoice-handoffs?ticketId=ticket",
  );
  request.mockResolvedValueOnce({ handoff: null });
  await expect(read({ request }, scope)).resolves.toBeNull();
  request.mockResolvedValueOnce({
    handoff: { ...draft, reconciliation: "MATCHED" },
  });
  await expect(read({ request }, scope)).rejects.toThrow(/mutabakat/);
});

it("sends exact minor-unit amounts and preserves changes after the draft", async () => {
  const external = {
    reference: "ABC2026000000001",
    issuedDay: "2026-12-12",
    amountMinor: "160",
  };
  const request = vi.fn().mockResolvedValue({
    ...draft,
    external,
    reconciliation: "DIFFERENT",
    saleChanged: true,
  });
  const result = await recordIssued({ request }, scope, {
    reference: external.reference,
    issuedDay: external.issuedDay,
    amountLira: "1,60",
  });
  expect(request).toHaveBeenCalledWith(
    "/businesses/salon/financial/invoice-handoffs/ticket/issued",
    "POST",
    external,
  );
  expect(result.saleChanged).toBe(true);
});

it("escapes spreadsheet formulas and emits the ticket total only once", () => {
  const csv = accountantCsv(draft);
  expect(csv).toContain(`"'  =SUM(1, 2), ""Hizmet"""`);
  expect(csv.match(/"160"/g)).toHaveLength(1);
});
