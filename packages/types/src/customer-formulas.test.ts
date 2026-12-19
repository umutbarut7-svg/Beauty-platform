import { expect, it, vi } from "vitest";
import {
  readCustomerFormulas,
  formulaQuantityLabel,
  readAppointmentFormulas,
  readFormulaDraft,
} from "./customer-formulas.js";
const line = {
  productId: "p",
  productName: "Test tint",
  sku: "T-01",
  brand: "Test",
  colorCode: "T-01",
  quantity: "12.5",
  unit: "G",
};
const visit = {
  appointmentId: "prior",
  startsAt: "2026-12-10T10:00:00Z",
  recordedAt: "2026-12-10T14:00:00Z",
  status: "COMPLETED",
  staffName: "Test",
  services: [
    {
      serviceId: "color",
      serviceName: "Test color",
      items: [{ ...line, unitCost: "77" }],
    },
  ],
};
const page = {
  businessId: "b",
  customerId: "c",
  items: [visit],
  nextCursor: null,
};
it("parses scoped private history and strips undeclared financial values", async () => {
  const api = {
    request: vi
      .fn()
      .mockResolvedValueOnce(page)
      .mockResolvedValueOnce({ ...page, customerId: "foreign" }),
  };
  expect(
    (await readCustomerFormulas(api, "b", "c")).items[0]?.services[0]?.items,
  ).toEqual([line]);
  await expect(readCustomerFormulas(api, "b", "c")).rejects.toThrow();
});
it("uses a read-only appointment-scoped draft request, validates the destination and strips cost data", async () => {
  const response = {
    businessId: "b",
    appointmentId: "next",
    sourceAppointmentId: "prior",
    serviceId: "color",
    items: [
      {
        product: {
          businessId: "b",
          id: "p",
          name: "Test tint",
          sku: "T-01",
          brand: "Test",
          colorCode: "T-01",
          unit: "G",
          stockQuantity: "15",
          isActive: true,
          unitCost: "77",
        },
        quantity: "12.5",
      },
    ],
  };
  const api = {
    request: vi
      .fn()
      .mockResolvedValueOnce({ ...page, appointmentId: "next" })
      .mockResolvedValueOnce(response)
      .mockResolvedValueOnce({ ...response, appointmentId: "foreign" }),
  };
  expect(
    (await readAppointmentFormulas(api, "b", "next", true)).items,
  ).toHaveLength(1);
  const result = await readFormulaDraft(
    api,
    "b",
    "next",
    "prior",
    "color",
    true,
  );
  expect(result).toEqual([
    {
      serviceId: "color",
      quantity: "12.5",
      product: {
        businessId: "b",
        id: "p",
        name: "Test tint",
        sku: "T-01",
        brand: "Test",
        colorCode: "T-01",
        unit: "G",
        stockQuantity: "15",
        isActive: true,
      },
    },
  ]);
  expect(api.request).toHaveBeenLastCalledWith(
    "/businesses/b/appointments/next/materials/operator/formulas/prior/color",
  );
  await expect(
    readFormulaDraft(api, "b", "next", "prior", "color", true),
  ).rejects.toThrow();
});

it("shows original and corrected gram amounts, but rejects zero-use formulas in a copyable appointment page", async () => {
  const corrected = {
    ...visit,
    correctionRevision: 1,
    correctedAt: "2026-12-17T14:00:00Z",
    services: [
      {
        ...visit.services[0],
        items: [{ ...line, quantity: "0", originalQuantity: "12.5" }],
      },
    ],
  };
  const api = {
    request: vi.fn().mockResolvedValue({ ...page, items: [corrected] }),
  };
  const result = await readCustomerFormulas(api, "b", "c");
  expect(result.items[0]).toMatchObject({
    correctionRevision: 1,
    correctedAt: corrected.correctedAt,
  });
  const correctedLine = result.items[0]!.services[0]!.items[0]!;
  expect(formulaQuantityLabel(correctedLine)).toBe(
    "0 g · İlk kayıt 12.5 g (kullanım iptal)",
  );
  expect(formulaQuantityLabel({ ...correctedLine, quantity: "10" })).toBe(
    "10 g · İlk kayıt 12.5 g",
  );
  expect(formulaQuantityLabel({ ...correctedLine, quantity: "12.5" })).toBe(
    "12.5 g",
  );
  await expect(
    readAppointmentFormulas(
      {
        request: vi.fn().mockResolvedValue({
          ...page,
          appointmentId: "next",
          items: [corrected],
        }),
      },
      "b",
      "next",
    ),
  ).rejects.toThrow();
});
