import { expect, it, vi } from "vitest";
import { businessAppointments as a } from "@beauty-platform/types";
import {
  managerBookingScope,
  sendManagerBooking,
  type ManagerBookingStore,
} from "./manager-booking";

const id = "12345678-1234-4123-8123-123456789abc";
const slot = {
  startsAt: "2099-01-01T10:00:00.000Z",
  endsAt: "2099-01-01T11:00:00.000Z",
};
const quote: a.BookingQuote = {
  businessId: "salon",
  businessCustomerId: "customer",
  staffMemberId: "expert",
  serviceId: "service",
  locationId: "location",
  date: "2099-01-01",
  timezone: "Europe/Istanbul",
  price: "200.00",
  currency: "TRY",
  slots: [slot],
  accountKind: "CRM_ONLY",
};
const pending = {
  command: a.prepareBooking(quote, slot, id, true),
  day: quote.date,
};
const receipt = {
  businessId: "salon",
  businessCustomerId: "customer",
  requestId: id,
  id: "visit",
};

it("retains the same confirmed command through an uncertain write and screen change", async () => {
  const request = vi
    .fn()
    .mockRejectedValueOnce(new Error("connection lost"))
    .mockResolvedValueOnce(receipt);
  const store: ManagerBookingStore = new Map();
  const scope = managerBookingScope("owner", "salon");
  await expect(
    sendManagerBooking({ request }, "owner", "salon", store, pending),
  ).rejects.toThrow("connection lost");
  expect(store.get(scope)).toEqual(pending);
  // A newly mounted manager form retrieves the exact same pending command.
  await expect(
    sendManagerBooking({ request }, "owner", "salon", store, store.get(scope)!),
  ).resolves.toEqual({ id: "visit" });
  expect(request.mock.calls[0]).toEqual(request.mock.calls[1]);
  expect(request.mock.calls[0]?.[0]).toBe(
    "/businesses/salon/appointments/manager-confirmed",
  );
  expect(store.has(scope)).toBe(false);
});

it("blocks a different command, another business and invalid receipts without releasing an uncertain command", async () => {
  const request = vi
    .fn()
    .mockResolvedValue({ ...receipt, businessId: "foreign" });
  const store: ManagerBookingStore = new Map();
  const scope = managerBookingScope("owner", "salon");
  await expect(
    sendManagerBooking({ request }, "owner", "salon", store, pending),
  ).rejects.toThrow("receipt mismatch");
  const changed = {
    ...pending,
    command: { ...pending.command, price: "250.00" },
  };
  await expect(
    sendManagerBooking({ request }, "owner", "salon", store, changed),
  ).rejects.toThrow("existing booking");
  await expect(
    sendManagerBooking({ request }, "owner", "foreign", store, pending),
  ).rejects.toThrow("scope mismatch");
  expect(request).toHaveBeenCalledTimes(1);
  expect(store.get(scope)).toEqual(pending);
  expect(
    store.get(managerBookingScope("other-owner", "salon")),
  ).toBeUndefined();
});
