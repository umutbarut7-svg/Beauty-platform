import { expect, it, vi } from "vitest";
import {
  attemptOperatorTicket,
  applyOperatorPermission,
  materialScope,
  readOperatorTicketProof,
} from "./ticket-desk-contract";
const app = {
  id: "visit",
  startsAt: "2026-12-19T10:00:00.000Z",
  currency: "TRY",
  label: "Sentetik",
  professional: null,
};
const receipt = {
  businessId: "shop",
  items: [
    {
      ticketId: "ticket",
      appointmentId: "visit",
      createdAt: "2026-12-19T11:00:00.000Z",
      total: "private",
    },
  ],
};
it("blocks an uncertain adisyon on the exact visit and reads proof without a second POST", async () => {
  const request = vi
    .fn()
    .mockRejectedValueOnce(new Error("synthetic lost response"))
    .mockResolvedValueOnce(receipt);
  const result = await attemptOperatorTicket({ request }, "shop", app);
  expect(result.status).toBe("UNCERTAIN");
  if (result.status !== "UNCERTAIN")
    throw new Error("Expected uncertain issue");
  await expect(
    readOperatorTicketProof({ request }, "other", "visit", result.scope),
  ).rejects.toThrow();
  await expect(
    readOperatorTicketProof({ request }, "shop", "another", result.scope),
  ).rejects.toThrow();
  expect(
    await readOperatorTicketProof({ request }, "shop", "visit", result.scope),
  ).toEqual([
    {
      ticketId: "ticket",
      appointmentId: "visit",
      createdAt: "2026-12-19T11:00:00.000Z",
    },
  ]);
  expect(request.mock.calls).toEqual([
    [
      "/ticket-desk/shop/appointments/visit",
      "POST",
      { expectedCurrency: "TRY" },
    ],
    ["/ticket-desk/shop/receipts?appointmentId=visit"],
  ]);
});
it("binds all limited operator material routes including the separate stock-only preview", async () => {
  const request = vi.fn().mockRejectedValue(new Error("synthetic transport"));
  const access = materialScope({ request }, "shop", "visit", true);
  const payload = {
    items: [{ productId: "product", quantity: "15", serviceId: "service" }],
    reason: "synthetic",
  };
  for (const action of [
    () => access.context(),
    () => access.products(undefined, "GOLD"),
    () => access.barcode("0123456789012"),
    () => access.suggestions("service"),
    () => access.formulas(),
    () => access.formulaDraft("prior", "service"),
    () => access.record(payload),
    () => access.receipt(),
    () => access.preview(payload),
  ])
    await expect(action()).rejects.toThrow("synthetic transport");
  const path = "/businesses/shop/appointments/visit/materials/operator";
  expect(request.mock.calls).toEqual([
    [path],
    [path + "/products?q=GOLD"],
    [path + "/products?sku=0123456789012"],
    [path + "/suggestions/service"],
    [path + "/formulas"],
    [path + "/formulas/prior/service"],
    [path, "POST", payload],
    [path],
    [path + "/preview", "POST", payload],
  ]);
});
it("preserves the manager cost preview route separately from the limited operator", async () => {
  const request = vi.fn().mockRejectedValue(new Error("synthetic transport"));
  const payload = {
    reason: "synthetic",
    items: [{ productId: "p", quantity: "1" }],
  };
  await expect(
    materialScope({ request }, "shop", "visit", false).preview(payload),
  ).rejects.toThrow("synthetic transport");
  expect(request).toHaveBeenCalledExactlyOnceWith(
    "/businesses/shop/appointments/visit/materials/preview",
    "POST",
    payload,
  );
});

it("does not remove a different authorization period; the exact grant timestamp is required", async () => {
  const request = vi.fn().mockResolvedValue({
    businessId: "shop",
    userId: "operator",
    enabled: false,
  });
  const change = {
    kind: "revoke" as const,
    id: "operator",
    email: "synthetic@example.test",
  };
  await expect(
    applyOperatorPermission({ request }, "shop", change),
  ).rejects.toThrow("Yetki dönemi");
  expect(request).not.toHaveBeenCalled();
  await applyOperatorPermission({ request }, "shop", {
    ...change,
    grantedAt: "2026-12-19T10:00:00.000Z",
  });
  expect(request).toHaveBeenCalledExactlyOnceWith(
    "/ticket-desk/shop/operators/operator?grantedAt=2026-12-19T10%3A00%3A00.000Z",
    "DELETE",
  );
});
