import { describe, expect, it, vi } from "vitest";
import {
  parseCollection,
  parseTicket,
  writeCollection,
  readAppointmentCollection,
} from "./appointment-collection";
const scope = { businessId: "business", appointmentId: "booking" };
const item = {
  ...scope,
  id: "entry",
  currency: "TRY",
  method: "POS",
  amountMinor: "10000",
};
describe("appointment collection boundary", () => {
  it("does not invent a payment method for legacy entries", () => {
    const result = parseCollection(
      {
        ...scope,
        currency: "TRY",
        remainingMinor: "2000",
        items: [{ ...item, method: null }],
      },
      scope,
    );
    expect(result.items[0]?.method).toBeNull();
  });
  it("rejects foreign appointment, duplicate and currency-mismatched receipts", () => {
    const base = {
      ...scope,
      currency: "TRY",
      remainingMinor: "0",
      items: [item],
    };
    expect(() =>
      parseCollection({ ...base, appointmentId: "foreign" }, scope),
    ).toThrow();
    expect(() =>
      parseCollection({ ...base, items: [item, item] }, scope),
    ).toThrow();
    expect(() =>
      parseCollection(
        { ...base, items: [{ ...item, currency: "EUR" }] },
        scope,
      ),
    ).toThrow();
  });
  it("validates service/product lines without adding returned units as revenue", () => {
    const line = {
      position: 1,
      kind: "SERVICE",
      label: "Hizmet",
      quantity: 1,
      returnedQuantity: 0,
      unitAmountMinor: "10000",
    };
    const ticket = { ...scope, id: "ticket", currency: "TRY", lines: [line] };
    expect(parseTicket({ ticket }, scope, "TRY")?.lines).toHaveLength(1);
    expect(() =>
      parseTicket(
        { ticket: { ...ticket, lines: [{ ...line, returnedQuantity: 2 }] } },
        scope,
        "TRY",
      ),
    ).toThrow();
  });
  it("sends exact explicit partial amount and request ID with no automatic retry", async () => {
    const command = {
      method: "POS" as const,
      amountMinor: "10000",
      requestId: "request-1",
    };
    const request = vi
      .fn()
      .mockResolvedValueOnce(item)
      .mockRejectedValueOnce(new Error("network"));
    await writeCollection({ request }, scope, command);
    await expect(writeCollection({ request }, scope, command)).rejects.toThrow(
      "network",
    );
    expect(request.mock.calls).toEqual([
      [
        "/businesses/business/financial/appointments/booking/collection",
        "POST",
        command,
      ],
      [
        "/businesses/business/financial/appointments/booking/collection",
        "POST",
        command,
      ],
    ]);
  });
});

describe("retail collection boundary", () => {
  const retail = {
    businessId: "business",
    retail: true as const,
    ticketId: "sale",
  };
  const receipt = {
    businessId: "business",
    ticketId: "sale",
    id: "receipt",
    currency: "TRY",
    method: "CASH",
    amountMinor: "250",
  };
  it("uses retail scope for reading a fresh balance and ticket", async () => {
    const ticket = {
      businessId: "business",
      id: "sale",
      appointmentId: null,
      currency: "TRY",
      lines: [
        {
          position: 1,
          kind: "PRODUCT",
          label: "Ürün",
          quantity: 2,
          returnedQuantity: 1,
          unitAmountMinor: "250",
        },
      ],
    };
    const request = vi
      .fn()
      .mockResolvedValueOnce({
        businessId: "business",
        ticketId: "sale",
        currency: "TRY",
        remainingMinor: "250",
        items: [receipt],
      })
      .mockResolvedValueOnce({ ticket });
    await expect(
      readAppointmentCollection({ request }, retail),
    ).resolves.toMatchObject({
      remainingMinor: "250",
      ticket: { id: "sale", lines: [{ returnedQuantity: 1 }] },
    });
    expect(request.mock.calls).toEqual([
      ["/businesses/business/financial/retail-tickets/sale/collection"],
      ["/businesses/business/financial/retail-tickets/sale"],
    ]);
  });
  it("rejects appointment receipts and unrelated retail receipts", async () => {
    const command = {
      method: "CASH" as const,
      amountMinor: "250",
      requestId: "key",
    };
    const request = vi
      .fn()
      .mockResolvedValueOnce({
        ...receipt,
        appointmentId: "sale",
        ticketId: undefined,
      })
      .mockResolvedValueOnce({ ...receipt, ticketId: "foreign" });
    await expect(
      writeCollection({ request }, retail, command),
    ).rejects.toThrow();
    await expect(
      writeCollection({ request }, retail, command),
    ).rejects.toThrow();
    expect(request).toHaveBeenCalledTimes(2);
  });
  it("reuses the confirmed partial payment key on retail retry", async () => {
    const command = {
      method: "CASH" as const,
      amountMinor: "250",
      requestId: "key",
    };
    const request = vi.fn().mockResolvedValue(receipt);
    await writeCollection({ request }, retail, command);
    expect(request).toHaveBeenCalledExactlyOnceWith(
      "/businesses/business/financial/retail-tickets/sale/collection",
      "POST",
      command,
    );
  });
});

it("opens only the retail ticket belonging to the customer selected in CRM", async () => {
  const scope = {
    businessId: "business",
    ticketId: "sale",
    retail: true as const,
    expectedCustomerId: "customer",
  };
  const collection = {
    businessId: scope.businessId,
    ticketId: scope.ticketId,
    currency: "TRY",
    remainingMinor: "500",
    items: [],
  };
  const ticket = {
    id: scope.ticketId,
    businessId: scope.businessId,
    businessCustomerId: scope.expectedCustomerId,
    appointmentId: null,
    currency: "TRY",
    lines: [
      {
        position: 1,
        kind: "PRODUCT",
        label: "Ürün",
        quantity: 2,
        returnedQuantity: 0,
        unitAmountMinor: "250",
      },
    ],
  };
  const request = vi
    .fn()
    .mockResolvedValueOnce(collection)
    .mockResolvedValueOnce({ ticket });
  await expect(
    readAppointmentCollection({ request }, scope),
  ).resolves.toMatchObject({
    ticket: { id: "sale" },
    remainingMinor: "500",
  });
  for (const foreign of [
    { ...ticket, businessCustomerId: "another" },
    { ...ticket, businessCustomerId: null },
    { ...ticket, businessCustomerId: undefined },
    { ...ticket, businessId: "another" },
    { ...ticket, id: "other-ticket" },
  ]) {
    request
      .mockResolvedValueOnce(collection)
      .mockResolvedValueOnce({ ticket: foreign });
    await expect(readAppointmentCollection({ request }, scope)).rejects.toThrow(
      "Invalid ticket scope",
    );
  }
  request.mockClear();
  await expect(
    readAppointmentCollection(
      { request },
      { ...scope, expectedCustomerId: "../other" },
    ),
  ).rejects.toThrow("Invalid collection scope");
  expect(request).not.toHaveBeenCalled();
});
