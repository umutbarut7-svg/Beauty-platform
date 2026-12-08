import { describe, expect, it, vi } from "vitest";
import { createSaleTicket, readSaleProducts, selectProduct, validateSelections } from "./sales-ticket";
const quote = { productId: "product", label: "Bakım ürünü", unitAmountMinor: "12550", revision: 3, stock: 2n };
const product = { id: "product", businessId: "a", name: quote.label, price: "125.50", currency: "TRY", revision: 3, stockQuantity: "2.000", unit: "UNIT", isActive: true };
describe("ticket product quotes", () => {
  it("selects only saleable tenant-owned stock with exact price and revision", async () => {
    const request = vi.fn().mockResolvedValue({ items: [product, { ...product, id: "other", unit: "ML" }], nextCursor: null });
    const result = await readSaleProducts({ request }, "a");
    expect(result.products).toEqual([quote]);
    expect(selectProduct(quote, "2")).toEqual({ productId: "product", quantity: 2, expectedRevision: 3, expectedUnitAmountMinor: "12550" });
    expect(() => selectProduct(quote, "3")).toThrow();
  });
  it("rejects a cross-business product and duplicate product selections", async () => {
    const request = vi.fn().mockResolvedValue({ items: [{ ...product, businessId: "b" }], nextCursor: null });
    await expect(readSaleProducts({ request }, "a")).rejects.toThrow();
    const selection = selectProduct(quote, "1");
    expect(() => validateSelections([selection, selection], true)).toThrow();
    expect(() => validateSelections([], true)).toThrow();
  });
  it("submits quote guards and rejects a changed receipt without retry", async () => {
    const draft = { requestId: "retail-1", products: [selectProduct(quote, "1")] };
    const line = { position: 1, kind: "PRODUCT", referenceId: "product", label: quote.label, quantity: 1, returnedQuantity: 0, unitAmountMinor: "12551" };
    const request = vi.fn().mockResolvedValue({ ticket: { id: "ticket", businessId: "a", appointmentId: null, currency: "TRY", retailRequestId: draft.requestId, lines: [line] } });
    await expect(createSaleTicket({ request }, "a", null, draft)).rejects.toThrow("Ticket quote mismatch");
    expect(request).toHaveBeenCalledExactlyOnceWith("/businesses/a/financial/retail-tickets", "POST", { products: draft.products, currency: "TRY", requestId: draft.requestId });
  });
});
