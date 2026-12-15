import { expect, it, vi } from "vitest";
import {
  readAppointmentMaterials,
  recordAppointmentMaterials,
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
