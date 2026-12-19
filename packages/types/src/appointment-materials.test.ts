import { expect, it, vi } from "vitest";
import {
  readAppointmentMaterials,
  recordAppointmentMaterials,
  readMaterialProducts,
  readMaterialBarcode,
  parseMaterialProduct,
  materialProductLabel,
  validMaterialDraft,
  materialBalancePreview,
  appendMaterialSuggestions,
  readMaterialSuggestions,
  readMaterialRecipe,
  saveMaterialRecipe,
  type MaterialProduct,
} from "./appointment-materials.js";

const payload = {
  reason: "Saç bakımı",
  items: [{ productId: "product-a", quantity: "1.250" }],
};
const receipt = {
  kind: "APPOINTMENT_CONSUMPTION",
  appointmentId: "appointment-a",
  operationId: "operation-a",
  serviceId: "service-a",
  serviceName: "Bakım",
  reason: payload.reason,
  createdAt: "2026-12-15T00:00:00.000Z",
  items: [
    {
      productId: "product-a",
      productName: "Şampuan",
      sku: "SKU",
      unit: "ML",
      quantity: "1.25",
      quantityAfter: "3.75",
      movementId: "movement-a",
    },
  ],
};

it("checks the exact approved materials and uses the same receipt when checking a booking", async () => {
  const api = {
    request: vi
      .fn()
      .mockResolvedValueOnce(receipt)
      .mockResolvedValueOnce({ consumption: receipt }),
  };
  const stored = await recordAppointmentMaterials(
    api,
    "business-a",
    "appointment-a",
    payload,
  );
  expect(api.request).toHaveBeenCalledWith(
    "/businesses/business-a/appointments/appointment-a/materials",
    "POST",
    payload,
  );
  expect(
    await readAppointmentMaterials(api, "business-a", "appointment-a"),
  ).toEqual(stored);
});
it("rejects foreign bookings and mismatched stock receipts", async () => {
  const api = {
    request: vi
      .fn()
      .mockResolvedValueOnce({
        consumption: { ...receipt, appointmentId: "foreign" },
      })
      .mockResolvedValueOnce({
        ...receipt,
        items: [{ ...receipt.items[0], quantity: "1.5" }],
      }),
  };
  await expect(
    readAppointmentMaterials(api, "business-a", "appointment-a"),
  ).rejects.toThrow();
  await expect(
    recordAppointmentMaterials(api, "business-a", "appointment-a", payload),
  ).rejects.toThrow();
});
it("matches the same stock item independently across services and rejects a shifted quantity", async () => {
  const items = ["a", "b"].map((id, i) => ({
    ...receipt.items[0]!,
    serviceId: "service-" + id,
    serviceName: id,
    movementId: "move-" + id,
    quantity: String(i + 1),
  }));
  const api = { request: vi.fn().mockResolvedValue({ ...receipt, items }) };
  const input = {
    ...payload,
    items: items.map(({ productId, quantity, serviceId }) => ({
      productId,
      quantity,
      serviceId,
    })),
  };
  await expect(
    recordAppointmentMaterials(api, "business-a", "appointment-a", input),
  ).resolves.toMatchObject({ items });
  await expect(
    recordAppointmentMaterials(api, "business-a", "appointment-a", {
      ...input,
      items: input.items.map((x) => ({
        ...x,
        quantity: x.quantity === "1" ? "2" : "1",
      })),
    }),
  ).rejects.toThrow();
});

const product: MaterialProduct = {
  businessId: "business-a",
  id: "product-a",
  name: "Test tint",
  sku: "TINT-01",
  brand: "Test",
  unit: "G",
  stockQuantity: "25.125",
  isActive: true,
};
it("previews exact measured balances without inventory-management or cost fields", () => {
  expect(materialBalancePreview(product, "5.125", "g")).toBe(
    "25,125 − 5,125 = 20 g",
  );
  expect(materialBalancePreview(product, "25.125", "g")).toBe(
    "25,125 − 25,125 = 0 g",
  );
  expect(materialBalancePreview(product, "25.126", "g")).toContain(
    "kontrol et",
  );
  expect(
    materialBalancePreview({ ...product, unit: "UNIT" }, "1.5", "adet"),
  ).toContain("kontrol et");
});
it("loads only appointment-scoped material choices and strips financial fields", async () => {
  const api = {
    request: vi
      .fn()
      .mockResolvedValueOnce({
        items: [
          { ...product, price: "99", unitCost: "1", lowStockThreshold: "2" },
        ],
        nextCursor: null,
      })
      .mockResolvedValueOnce({
        items: [{ ...product, businessId: "foreign" }],
        nextCursor: null,
      }),
  };
  expect(
    await readMaterialProducts(
      api,
      "business-a",
      "appointment-a",
      undefined,
      "TINT-01",
      true,
    ),
  ).toEqual({ items: [product], nextCursor: null });
  expect(api.request).toHaveBeenCalledWith(
    "/businesses/business-a/appointments/appointment-a/materials/operator/products?q=TINT-01",
  );
  await expect(
    readMaterialProducts(
      api,
      "business-a",
      "appointment-a",
      undefined,
      undefined,
      true,
    ),
  ).rejects.toThrow();
});
it("resolves a scanned code exactly, preserves leading zeroes and strips operator cost fields", async () => {
  const code = "0123456789012";
  const scanned = { ...product, sku: code };
  const request = vi.fn().mockResolvedValue({
    items: [
      { ...scanned, unitCost: "99", price: "100", lowStockThreshold: "2" },
    ],
    nextCursor: null,
  });
  expect(
    await readMaterialBarcode(
      { request },
      "business-a",
      "appointment-a",
      code,
      true,
    ),
  ).toEqual({ items: [scanned], nextCursor: null });
  expect(request).toHaveBeenCalledExactlyOnceWith(
    "/businesses/business-a/appointments/appointment-a/materials/operator/products?sku=0123456789012",
  );
  for (const response of [
    { items: [{ ...scanned, sku: "X" + code }], nextCursor: null },
    { items: [{ ...scanned, businessId: "foreign" }], nextCursor: null },
    { items: [scanned, scanned], nextCursor: null },
    { items: [scanned], nextCursor: "next" },
  ]) {
    request.mockResolvedValue(response);
    await expect(
      readMaterialBarcode(
        { request },
        "business-a",
        "appointment-a",
        code,
        true,
      ),
    ).rejects.toThrow();
  }
  request.mockClear();
  await expect(
    readMaterialBarcode(
      { request },
      "business-a",
      "appointment-a",
      "0123456789013",
      true,
    ),
  ).rejects.toThrow();
  expect(request).not.toHaveBeenCalled();
});
it("validates revised decimal amounts across distinct services without duplicating or overdrawing stock", () => {
  const line = (serviceId: string, quantity: string, p = product) => ({
    serviceId,
    quantity,
    product: p,
  });
  expect(validMaterialDraft([line("s-a", "5,125"), line("s-b", "20")])).toBe(
    true,
  );
  expect(validMaterialDraft([line("s-a", "5,126"), line("s-b", "20")])).toBe(
    false,
  );
  expect(validMaterialDraft([line("s-a", ""), line("s-b", "20")])).toBe(false);
  expect(validMaterialDraft([line("s-a", "5"), line("s-a", "10")])).toBe(false);
  expect(
    validMaterialDraft([line("s-a", "1.5", { ...product, unit: "UNIT" })]),
  ).toBe(false);
  expect(
    validMaterialDraft([
      line("s-a", "0.125"),
      line("s-b", "1", { ...product, stockQuantity: "3" }),
    ]),
  ).toBe(false);
});

it("appends a second service's suggestions without replacing the first service's actual amounts", () => {
  const first = [{ product, serviceId: "service-a", quantity: "5.125" }];
  const fresh = { ...product, stockQuantity: "30" };
  const next = appendMaterialSuggestions(
    first,
    [
      { product: fresh, serviceId: "service-b", quantity: "20" },
      {
        product: { ...fresh, id: "product-b", sku: "TINT-02" },
        serviceId: "service-b",
        quantity: "1.25",
      },
    ],
    "business-a",
    "service-b",
  );
  expect(next?.map(({ serviceId, quantity }) => [serviceId, quantity])).toEqual(
    [
      ["service-a", "5.125"],
      ["service-b", "20"],
      ["service-b", "1.25"],
    ],
  );
  expect(next?.[0]?.product.stockQuantity).toBe("30");
  expect(first[0]?.product.stockQuantity).toBe("25.125");
  expect(validMaterialDraft(next!)).toBe(true);
  // Older suggested amounts may exceed stock but remain editable; only the
  // explicit review/confirmation should reject this combined draft.
  next![1] = { ...next![1]!, quantity: "25" };
  expect(validMaterialDraft(next!)).toBe(false);
});

it("rejects duplicate service, changed color, cross-tenant and oversized suggestion drafts", () => {
  const current = [{ product, serviceId: "service-a", quantity: "5" }];
  const line = { product, serviceId: "service-b", quantity: "2" };
  const append = (items: typeof current, serviceId = "service-b") =>
    appendMaterialSuggestions(current, items, "business-a", serviceId);
  expect(append([current[0]!], "service-a")).toBeNull();
  expect(append([line, line])).toBeNull();
  expect(
    append([{ ...line, product: { ...product, colorCode: "B.02" } }]),
  ).toBeNull();
  expect(
    append([{ ...line, product: { ...product, businessId: "foreign" } }]),
  ).toBeNull();
  expect(
    append(
      Array.from({ length: 50 }, (_, i) => ({
        ...line,
        product: { ...product, id: `p-${i}` },
      })),
    ),
  ).toBeNull();
  expect(append([{ ...line, quantity: "0" }])).toBeNull();
  expect(current).toEqual([{ product, serviceId: "service-a", quantity: "5" }]);
});

it("reads only the selected visit and service's average recipe without writing stock or exposing prices", async () => {
  const response = {
    businessId: "business-a",
    appointmentId: "appointment-a",
    serviceId: "service-a",
    revision: 2,
    items: [
      {
        product: {
          ...product,
          price: "100",
          unitCost: "5",
          lowStockThreshold: "10",
        },
        quantity: "50",
      },
    ],
  };
  const api = { request: vi.fn().mockResolvedValue(response) };
  const draft = await readMaterialSuggestions(
    api,
    "business-a",
    "appointment-a",
    "service-a",
    true,
  );
  expect(draft).toEqual([{ product, serviceId: "service-a", quantity: "50" }]);
  expect(api.request).toHaveBeenCalledExactlyOnceWith(
    "/businesses/business-a/appointments/appointment-a/materials/operator/suggestions/service-a",
  );
  // Planned quantity is not an actual stock authorization.
  expect(validMaterialDraft(draft)).toBe(false);
  expect(validMaterialDraft([{ ...draft[0]!, quantity: "20" }])).toBe(true);
  for (const invalid of [
    { ...response, serviceId: "other" },
    { ...response, revision: 0 },
    { ...response, items: [response.items[0], response.items[0]] },
    {
      ...response,
      items: [{ product: { ...product, businessId: "other" }, quantity: "50" }],
    },
    {
      ...response,
      items: [{ product: { ...product, unit: "UNIT" }, quantity: "1.5" }],
    },
  ]) {
    api.request.mockResolvedValueOnce(invalid);
    await expect(
      readMaterialSuggestions(
        api,
        "business-a",
        "appointment-a",
        "service-a",
        true,
      ),
    ).rejects.toThrow();
  }
  api.request.mockResolvedValueOnce({ ...response, revision: 0, items: [] });
  await expect(
    readMaterialSuggestions(
      api,
      "business-a",
      "appointment-a",
      "service-a",
      true,
    ),
  ).resolves.toEqual([]);
});

it("saves an explicitly reviewed recipe revision and detects changed variants or mismatched responses", async () => {
  const item = {
    productId: "product-a",
    productName: "Test tint",
    sku: "TINT-01",
    brand: "Test",
    colorCode: "5.1",
    modelName: "Synthetic model",
    seriesName: "Synthetic series",
    unit: "G" as const,
    quantity: "50",
    variantAvailable: true,
  };
  const scope = { businessId: "business-a", serviceId: "service-a" };
  const api = {
    request: vi
      .fn()
      .mockResolvedValueOnce({ ...scope, revision: 1, items: [item] })
      .mockResolvedValueOnce({
        ...scope,
        revision: 2,
        items: [{ ...item, quantity: "45" }],
      }),
  };
  const read = await readMaterialRecipe(api, "business-a", "service-a");
  expect(read.revision).toBe(1);
  const next = { ...read, items: [{ ...item, quantity: "45" }] };
  expect(
    await saveMaterialRecipe(api, "business-a", "service-a", next),
  ).toEqual({ revision: 2, items: [{ ...item, quantity: "45" }] });
  expect(api.request).toHaveBeenLastCalledWith(
    "/businesses/business-a/products/service-material-recipes/service-a",
    "PUT",
    {
      expectedRevision: 1,
      items: [
        {
          productId: "product-a",
          quantity: "45",
          expectedVariant: JSON.stringify(["TINT-01", "G", "Test", "5.1"]),
        },
      ],
    },
  );
  await expect(
    saveMaterialRecipe(api, "business-a", "service-a", {
      ...next,
      items: [{ ...item, variantAvailable: false }],
    }),
  ).rejects.toThrow();
  expect(api.request).toHaveBeenCalledTimes(2);
  api.request.mockResolvedValueOnce({
    ...scope,
    revision: 2,
    items: [{ ...item, quantity: "46" }],
  });
  await expect(
    saveMaterialRecipe(api, "business-a", "service-a", next),
  ).rejects.toThrow();
  api.request.mockResolvedValueOnce({
    ...scope,
    revision: 2,
    items: [{ ...item, quantity: "45", seriesName: "Changed" }],
  });
  await expect(
    saveMaterialRecipe(api, "business-a", "service-a", next),
  ).rejects.toThrow();
  api.request.mockResolvedValueOnce({
    ...scope,
    serviceId: "other",
    revision: 1,
    items: [item],
  });
  await expect(
    readMaterialRecipe(api, "business-a", "service-a"),
  ).rejects.toThrow();
});
it("exposes corrected receipt revision without changing the original identity", async () => {
  const corrected = {
    ...receipt,
    operationId: "correction",
    originalOperationId: receipt.operationId,
    correctionRevision: 1,
    correctedAt: receipt.createdAt,
    items: [{ ...receipt.items[0], quantity: "1", originalQuantity: "1.25" }],
  };
  const stored = await readAppointmentMaterials(
    { request: vi.fn().mockResolvedValue({ consumption: corrected }) },
    "business-a",
    "appointment-a",
  );
  expect(stored).toMatchObject({
    operationId: "correction",
    originalOperationId: receipt.operationId,
    correctionRevision: 1,
    items: [{ quantity: "1", originalQuantity: "1.25" }],
  });
});

it("shows immutable variant metadata in appointment material choices without leaking cost or scope", () => {
  const row = {
    ...product,
    modelName: "Wavy",
    seriesName: "Series",
    lengthCm: "50-65",
    colorCode: "5.1",
    unit: "UNIT",
    price: "500",
    unitCost: "20",
    stockQuantity: "5",
    lowStockThreshold: "2",
  };
  const actual = parseMaterialProduct(row, "business-a", true);
  expect(actual).toMatchObject({
    modelName: "Wavy",
    seriesName: "Series",
    lengthCm: "50-65",
    colorCode: "5.1",
  });
  expect(materialProductLabel(actual)).toBe(
    "Test tint · Test · Series · Wavy · 50-65 cm · 5.1 · TINT-01",
  );
  expect(actual).not.toHaveProperty("price");
  expect(actual).not.toHaveProperty("unitCost");
  expect(actual).not.toHaveProperty("lowStockThreshold");
  const line = { product: actual, serviceId: "service-a", quantity: "1" };
  const changed = {
    ...line,
    serviceId: "service-b",
    product: { ...actual, lengthCm: "70" },
  };
  expect(
    appendMaterialSuggestions([line], [changed], "business-a", "service-b"),
  ).toBeNull();
  expect(validMaterialDraft([line, changed])).toBe(false);
  expect(() =>
    parseMaterialProduct({ ...row, lengthCm: "65-50" }, "business-a", true),
  ).toThrow();
  expect(() =>
    parseMaterialProduct({ ...row, businessId: "foreign" }, "business-a", true),
  ).toThrow();
});
