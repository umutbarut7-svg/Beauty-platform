import { expect, it, vi } from "vitest";
import {
  confirmMaterialCorrection,
  findMaterialCorrection,
  materialCorrectionInput,
  previewMaterialCorrection,
  readMaterialCorrections,
} from "./material-corrections.js";
const scope = { businessId: "business", appointmentId: "visit" };
const captured = {
  movementId: "movement",
  productId: "product",
  serviceId: "service",
  serviceName: "Color",
  productName: "Synthetic dye",
  sku: "T-01",
  brand: "Synthetic",
  colorCode: "T-01",
  unit: "G",
  quantity: "45",
  quantityAfter: "170",
};
const initial = {
  ...scope,
  currency: "TRY",
  originalOperationId: "receipt",
  expectedOperationId: "receipt",
  revision: 0,
  items: [captured],
  history: [],
  nextBefore: null,
};
const delta = {
  movementId: "movement",
  productId: "product",
  serviceId: "service",
  unit: "G",
  before: "45",
  after: "40",
  direction: "IN",
  difference: "5",
};
const plan = {
  ...scope,
  expectedOperationId: "receipt",
  available: true,
  lines: [delta],
  products: [
    {
      productId: "product",
      unit: "G",
      stockBefore: "170",
      stockAfter: "175",
      expectedRevision: 3,
      available: true,
    },
  ],
};
const correction = {
  revision: 1,
  operationId: "corrected",
  previousOperationId: "receipt",
  createdAt: "2026-12-17T10:00:00.000Z",
  actorId: "manager",
  reason: "Measured again",
  lines: [{ ...delta, correctionMovementId: "delta", stockAfter: "175" }],
};
const latest = {
  ...initial,
  revision: 1,
  expectedOperationId: "corrected",
  items: [
    {
      ...captured,
      quantity: "40",
      originalQuantity: "45",
      quantityAfter: "175",
    },
  ],
  history: [correction],
};

it("validates exact preview and confirmation, then reconciles a lost response from the immutable history", async () => {
  const api = {
    request: vi
      .fn()
      .mockResolvedValueOnce(initial)
      .mockResolvedValueOnce(plan)
      .mockResolvedValueOnce({
        ...scope,
        ...correction,
        kind: "APPOINTMENT_CONSUMPTION_CORRECTION",
      })
      .mockResolvedValueOnce(latest),
  };
  const state = await readMaterialCorrections(
    api,
    scope.businessId,
    scope.appointmentId,
  );
  const review = await previewMaterialCorrection(
    api,
    state,
    { movement: "40" },
    "Measured again",
  );
  expect(review.available).toBe(true);
  expect(await confirmMaterialCorrection(api, review)).toEqual({
    operationId: "corrected",
    revision: 1,
  });
  expect(api.request).toHaveBeenNthCalledWith(
    3,
    "/businesses/business/appointments/visit/materials/corrections",
    "POST",
    {
      expectedOperationId: "receipt",
      reason: "Measured again",
      items: [{ movementId: "movement", quantity: "40" }],
      expectedProducts: [{ productId: "product", expectedRevision: 3 }],
    },
  );
  expect(
    findMaterialCorrection(
      await readMaterialCorrections(api, "business", "visit"),
      review,
    ),
  ).toMatchObject({ operationId: "corrected" });
  expect(
    findMaterialCorrection(
      await readMaterialCorrections(
        { request: vi.fn().mockResolvedValue(latest) },
        "business",
        "visit",
      ),
      { ...review, reason: "Different" },
    ),
  ).toBeUndefined();
});
it("rejects a mismatched tenant, invented stock delta, tampered confirmation and invalid unit", async () => {
  await expect(
    readMaterialCorrections(
      {
        request: vi.fn().mockResolvedValue({ ...initial, businessId: "other" }),
      },
      "business",
      "visit",
    ),
  ).rejects.toThrow();
  const state = await readMaterialCorrections(
    { request: vi.fn().mockResolvedValue(initial) },
    "business",
    "visit",
  );
  expect(() => materialCorrectionInput(state, { missing: "30" })).toThrow();
  expect(() => materialCorrectionInput(state, { movement: "45.0" })).toThrow();
  await expect(
    previewMaterialCorrection(
      {
        request: vi.fn().mockResolvedValue({
          ...plan,
          products: [{ ...plan.products[0], stockAfter: "176" }],
        }),
      },
      state,
      { movement: "40" },
      "Measured again",
    ),
  ).rejects.toThrow();
  const review = await previewMaterialCorrection(
    { request: vi.fn().mockResolvedValue(plan) },
    state,
    { movement: "40" },
    "Measured again",
  );
  await expect(
    confirmMaterialCorrection(
      {
        request: vi.fn().mockResolvedValue({
          ...scope,
          ...correction,
          reason: "Different",
          kind: "APPOINTMENT_CONSUMPTION_CORRECTION",
        }),
      },
      review,
    ),
  ).rejects.toThrow();
});
it("can restore an originally captured line corrected to zero without inventing consumption", async () => {
  const zero = {
    ...latest,
    items: [{ ...captured, originalQuantity: "45", quantity: "0" }],
    history: [
      {
        ...correction,
        lines: [
          {
            ...delta,
            after: "0",
            difference: "45",
            correctionMovementId: "delta",
            stockAfter: "215",
          },
        ],
      },
    ],
  };
  const state = await readMaterialCorrections(
    { request: vi.fn().mockResolvedValue(zero) },
    "business",
    "visit",
  );
  expect(materialCorrectionInput(state, { movement: "2,5" })).toEqual({
    expectedOperationId: "corrected",
    items: [{ movementId: "movement", quantity: "2.5" }],
  });
});

it("validates complete same-currency monetary totals but keeps stock review usable if cost is unavailable", async () => {
  const state = await readMaterialCorrections(
    { request: vi.fn().mockResolvedValue(initial) },
    "business",
    "visit",
  );
  const validCost = {
    status: "AVAILABLE",
    currency: "TRY",
    minorUnit: 2,
    products: [{ productId: "product", beforeMinor: "900", afterMinor: "800" }],
    beforeMinor: "900",
    afterMinor: "800",
    deltaMinor: "-100",
  };
  const review = (costPreview: unknown) =>
    previewMaterialCorrection(
      { request: vi.fn().mockResolvedValue({ ...plan, costPreview }) },
      state,
      { movement: "40" },
      "Measured",
    );
  expect((await review(validCost)).costPreview).toEqual(validCost);
  expect((await review(undefined)).costPreview).toBeUndefined();
  for (const bad of [
    { status: "UNAVAILABLE" },
    { ...validCost, currency: "USD" },
    { ...validCost, minorUnit: 7 },
    { ...validCost, products: [] },
    {
      ...validCost,
      products: [{ ...validCost.products[0], productId: "foreign" }],
    },
    {
      ...validCost,
      products: [{ ...validCost.products[0], beforeMinor: "100" }],
    },
    { ...validCost, deltaMinor: "100" },
    { ...validCost, beforeMinor: "9.00" },
  ]) {
    const result = await review(bad);
    expect(result.available).toBe(true);
    expect(result.costPreview).toEqual({ status: "UNAVAILABLE" });
  }
  const oldState = { ...state, currency: undefined };
  expect(
    (
      await previewMaterialCorrection(
        {
          request: vi
            .fn()
            .mockResolvedValue({ ...plan, costPreview: validCost }),
        },
        oldState,
        { movement: "40" },
        "Measured",
      )
    ).costPreview,
  ).toEqual({ status: "UNAVAILABLE" });
});
