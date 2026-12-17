import { it, expect, vi } from "vitest";
import { readIssued } from "./finance/ticket-desk.js";
const entry = {
  appointmentId: "visit",
  ticketId: "ticket",
  createdAt: "2026-01-01T10:00:00.000Z",
};
it("reads only operator proof by visit or recent list without replaying issuance", async () => {
  const request = vi.fn().mockResolvedValue({
    businessId: "shop",
    items: [{ ...entry, total: "private" }],
  });
  expect(await readIssued({ request }, "shop", "visit")).toEqual([entry]);
  expect(await readIssued({ request }, "shop")).toEqual([entry]);
  expect(request.mock.calls).toEqual([
    ["/ticket-desk/shop/receipts?appointmentId=visit"],
    ["/ticket-desk/shop/receipts"],
  ]);
});
it.each([
  { businessId: "else", items: [entry] },
  { businessId: "shop", items: [{ ...entry, appointmentId: "another" }] },
  { businessId: "shop", items: [{ ...entry, createdAt: "invalid" }] },
  { businessId: "shop", items: [entry, entry] },
])("rejects mismatched evidence %#", async (data) => {
  await expect(
    readIssued({ request: vi.fn().mockResolvedValue(data) }, "shop", "visit"),
  ).rejects.toThrow();
});
