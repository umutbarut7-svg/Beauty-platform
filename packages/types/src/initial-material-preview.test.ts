import { describe, expect, it, vi } from "vitest";
import {
  previewAppointmentMaterials,
  materialPreviewMatchesProduct,
  sameMaterialIdentity,
} from "./appointment-materials.js";
import type { MvpApiClient } from "./mvp-client.js";
const payload = {
  reason: "Test",
  items: [
    { productId: "p", serviceId: "s1", quantity: "30" },
    { productId: "p", serviceId: "s2", quantity: "15" },
  ],
};
const valid = {
  businessId: "b",
  appointmentId: "a",
  products: [
    {
      productId: "p",
      productName: "Boya",
      sku: "TEST",
      brand: "Örnek",
      colorCode: "T-01",
      unit: "G",
      quantity: "45",
      stockBefore: "215",
      stockAfter: "170",
      expectedRevision: 4,
    },
  ],
  costPreview: {
    status: "AVAILABLE",
    currency: "TRY",
    minorUnit: 2,
    products: [{ productId: "p", costMinor: "900" }],
    totalMinor: "900",
  },
};
const api = (value: unknown) =>
  ({ request: vi.fn().mockResolvedValue(value) }) as Pick<
    MvpApiClient,
    "request"
  >;
describe("initial material preview", () => {
  it("validates shared-product sums and binds the preview revision", async () => {
    const client = api(valid);
    expect(
      await previewAppointmentMaterials(client, "b", "a", payload),
    ).toMatchObject({
      expectedProducts: [{ productId: "p", expectedRevision: 4 }],
      costPreview: { totalMinor: "900" },
    });
    expect(client.request).toHaveBeenCalledWith(
      "/businesses/b/appointments/a/materials/preview",
      "POST",
      payload,
    );
  });
  it("uses only the operator preview and rejects any cost payload", async () => {
    const client = api({ ...valid, costPreview: undefined });
    expect(
      await previewAppointmentMaterials(client, "b", "a", payload, true),
    ).toMatchObject({
      expectedProducts: [{ productId: "p", expectedRevision: 4 }],
      costPreview: undefined,
    });
    expect(client.request).toHaveBeenCalledExactlyOnceWith(
      "/businesses/b/appointments/a/materials/operator/preview",
      "POST",
      payload,
    );
    await expect(
      previewAppointmentMaterials(api(valid), "b", "a", payload, true),
    ).rejects.toThrow();
  });
  it("preserves complete measured product identity, including model, series, length and package net", async () => {
    const variant = {
      modelName: "Model",
      seriesName: "Gold",
      lengthCm: "50-65",
      packageNetQuantity: "450",
    };
    const preview = (
      await previewAppointmentMaterials(
        api({
          ...valid,
          products: [{ ...valid.products[0], ...variant }],
        }),
        "b",
        "a",
        payload,
      )
    ).products[0]!;
    const product = {
      id: "p",
      name: "Boya",
      sku: "TEST",
      brand: "Örnek",
      colorCode: "T-01",
      unit: "G" as const,
      isActive: true as const,
      businessId: "b",
      stockQuantity: "215",
      ...variant,
      packageNetQuantity: "450.000",
    };
    expect(materialPreviewMatchesProduct(preview, product)).toBe(true);
    expect(
      sameMaterialIdentity(product, {
        ...product,
        stockQuantity: "170",
        packageNetQuantity: "450",
      }),
    ).toBe(true);
    for (const changed of [
      { modelName: "Other" },
      { seriesName: "Black" },
      { lengthCm: "60" },
      { packageNetQuantity: "500" },
      { name: "Other" },
    ]) {
      expect(
        materialPreviewMatchesProduct(preview, { ...product, ...changed }),
      ).toBe(false);
      expect(sameMaterialIdentity(product, { ...product, ...changed })).toBe(
        false,
      );
    }
  });
  it("rejects invalid stock math and foreign appointments", async () => {
    await expect(
      previewAppointmentMaterials(
        api({ ...valid, appointmentId: "other" }),
        "b",
        "a",
        payload,
      ),
    ).rejects.toThrow();
    await expect(
      previewAppointmentMaterials(
        api({
          ...valid,
          products: [{ ...valid.products[0], stockAfter: "171" }],
        }),
        "b",
        "a",
        payload,
      ),
    ).rejects.toThrow();
  });
  it("rejects a changed catalogue variant even with the same product ID", async () => {
    const preview = (
      await previewAppointmentMaterials(api(valid), "b", "a", payload)
    ).products[0]!;
    const product = {
      id: "p",
      name: "Boya",
      sku: "TEST",
      brand: "Örnek",
      colorCode: "T-01",
      unit: "G" as const,
      isActive: true as const,
      businessId: "b",
      stockQuantity: "215",
    };
    expect(materialPreviewMatchesProduct(preview, product)).toBe(true);
    expect(
      materialPreviewMatchesProduct(preview, { ...product, colorCode: "T-02" }),
    ).toBe(false);
  });
  it("does not expose cost when the server withholds it", async () => {
    expect(
      (
        await previewAppointmentMaterials(
          api({ ...valid, costPreview: undefined }),
          "b",
          "a",
          payload,
        )
      ).costPreview,
    ).toBeUndefined();
  });
  it("does not show fabricated totals or foreign product costs", async () => {
    for (const costPreview of [
      { ...valid.costPreview, totalMinor: "901" },
      {
        ...valid.costPreview,
        products: [{ productId: "other", costMinor: "900" }],
      },
      { ...valid.costPreview, currency: "invalid" },
      { status: "UNAVAILABLE" },
    ])
      expect(
        (
          await previewAppointmentMaterials(
            api({ ...valid, costPreview }),
            "b",
            "a",
            payload,
          )
        ).costPreview,
      ).toEqual({ status: "UNAVAILABLE" });
  });
});
