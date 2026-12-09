import { describe, it, expect, vi } from "vitest";
import {
  prepareBooking,
  postBooking,
  readBookingQuote,
  type BookingQuote,
} from "./business-appointments.js";
const key = "12345678-1234-4123-8123-123456789abc";
const slot = {
  startsAt: "2099-01-01T10:00:00.000Z",
  endsAt: "2099-01-01T11:00:00.000Z",
};
const quote: BookingQuote = {
  businessId: "b",
  businessCustomerId: "c",
  staffMemberId: "s",
  serviceId: "v",
  locationId: "l",
  date: "2099-01-01",
  timezone: "Europe/Istanbul",
  price: "100.00",
  currency: "TRY",
  slots: [slot],
};
describe("manager booking command", () => {
  it("requires explicit agreement and quoted slot", () => {
    expect(() => prepareBooking(quote, slot, key, false)).toThrow();
    expect(() =>
      prepareBooking(
        quote,
        { ...slot, endsAt: "2099-01-01T12:00:00.000Z" },
        key,
        true,
      ),
    ).toThrow();
    expect(prepareBooking(quote, slot, key, true)).toMatchObject({
      requestId: key,
      price: "100.00",
      customerAgreed: true,
    });
  });
  it("rejects foreign or changed quote and receipt", async () => {
    const selection = {
      businessCustomerId: "c",
      staffMemberId: "s",
      serviceId: "v",
      locationId: "l",
      date: "2099-01-01",
    };
    const request = vi
      .fn()
      .mockResolvedValueOnce(quote)
      .mockResolvedValueOnce({ ...quote, locationId: "other" })
      .mockResolvedValueOnce({
        businessId: "b",
        businessCustomerId: "c",
        requestId: key,
        id: "a",
      })
      .mockResolvedValueOnce({
        businessId: "other",
        businessCustomerId: "c",
        requestId: key,
        id: "a",
      });
    await expect(
      readBookingQuote({ request }, "b", selection, quote.timezone),
    ).resolves.toEqual(quote);
    await expect(
      readBookingQuote({ request }, "b", selection, quote.timezone),
    ).rejects.toThrow("mismatch");
    const command = prepareBooking(quote, slot, key, true);
    await expect(postBooking({ request }, "b", command)).resolves.toEqual({
      id: "a",
    });
    await expect(postBooking({ request }, "b", command)).rejects.toThrow(
      "receipt",
    );
  });
});
