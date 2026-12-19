import { expect, it } from "vitest";
import { capturedFormulas } from "./formula-history.js";
const line = (
  id: string,
  serviceId: string,
  quantity: string,
  colorCode?: string,
) => ({
  productId: id,
  productName: "Synthetic tint",
  sku: "SKU-" + id,
  brand: "Test",
  serviceId,
  serviceName: serviceId,
  unit: "G",
  quantity,
  ...(colorCode ? { colorCode } : {}),
  unitCost: "900",
  quantityAfter: "3",
});
const receipt = {
  kind: "APPOINTMENT_CONSUMPTION",
  appointmentId: "source",
  createdAt: "2026-12-17T00:00:00.000Z",
  staffName: "Test expert",
  items: [
    line("a", "color", "12.5", "T-01"),
    line("b", "color", "4.25", "T-02"),
    line("c", "color", "15"),
    line("d", "care", "1"),
  ],
};
it("keeps separate confirmed color variants and related actual-use rows per service without monetary fields", () => {
  const result = capturedFormulas(receipt, "source");
  expect(result?.services).toEqual([
    {
      serviceId: "color",
      serviceName: "color",
      items: [
        {
          productId: "a",
          productName: "Synthetic tint",
          sku: "SKU-a",
          brand: "Test",
          unit: "G",
          quantity: "12.5",
          colorCode: "T-01",
        },
        {
          productId: "b",
          productName: "Synthetic tint",
          sku: "SKU-b",
          brand: "Test",
          unit: "G",
          quantity: "4.25",
          colorCode: "T-02",
        },
        {
          productId: "c",
          productName: "Synthetic tint",
          sku: "SKU-c",
          brand: "Test",
          unit: "G",
          quantity: "15",
        },
      ],
    },
  ]);
  expect(result?.staffName).toBe("Test expert");
});
it("does not infer shades from SKU, accept mismatched visits or merge duplicate lines", () => {
  expect(
    capturedFormulas(
      { ...receipt, items: [line("a", "color", "2")] },
      "source",
    ),
  ).toBeNull();
  expect(capturedFormulas(receipt, "other")).toBeNull();
  expect(
    capturedFormulas(
      { ...receipt, items: [...receipt.items, receipt.items[0]] },
      "source",
    ),
  ).toBeNull();
});
it("keeps corrected zero-usage shade in history with the original quantity", () => {
  const corrected = {
    ...receipt,
    correctionRevision: 1,
    correctedAt: receipt.createdAt,
    items: receipt.items.map((item, i) => ({
      ...item,
      originalQuantity: item.quantity,
      quantity: i === 0 ? "0" : item.quantity,
    })),
  };
  expect(capturedFormulas(corrected, "source")).toMatchObject({
    correctionRevision: 1,
    services: [
      {
        items: [
          {
            productId: "a",
            colorCode: "T-01",
            quantity: "0",
            originalQuantity: "12.5",
          },
          expect.anything(),
          expect.anything(),
        ],
      },
    ],
  });
  expect(
    capturedFormulas({ ...corrected, correctionRevision: undefined }, "source"),
  ).toBeNull();
});
