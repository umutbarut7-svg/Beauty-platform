/* eslint-disable @typescript-eslint/no-explicit-any */
import { ConflictException, ForbiddenException } from "@nestjs/common";
import { EXPERT_CONSULTATION_NOTE } from "@beauty-platform/types";
import { describe, expect, it, vi } from "vitest";
import { AppointmentsService } from "./appointments.service.js";

const customerUser = {
  id: "customer-user",
  email: "customer@test.invalid",
  role: "CUSTOMER" as const,
};
const staffUser = {
  id: "staff-user",
  email: "staff@test.invalid",
  role: "STAFF" as const,
};
const owner = {
  id: "owner-user",
  email: "owner@test.invalid",
  role: "BUSINESS_OWNER" as const,
};

function fixture(
  options: {
    overlap?: boolean;
    unavailable?: boolean;
    unlinkedStaff?: boolean;
    reassignedBeforeWrite?: boolean;
    profiles?: Array<Record<string, any>>;
    profileRace?: boolean;
    privateBusiness?: boolean;
  } = {},
) {
  let listWhere: any;
  const history: any[] = [];
  const profiles = options.profiles ?? [];
  let profileRace = options.profileRace;
  const appointment = {
    id: "appointment",
    businessId: "business",
    customerId: "customer",
    staffId: null as string | null,
    staffMemberId: "staff-member" as string | null,
    serviceId: "service",
    locationId: "location",
    startsAt: new Date(Date.now() + 86400000),
    endsAt: new Date(Date.now() + 90000000),
    status: "CONFIRMED",
    internalNote: "synthetic internal note",
    customerNote: "synthetic customer request",
    staffMember: {
      id: "staff-member",
      user: { id: "staff-user", email: "private-staff@example.test" },
    },
    updatedAt: new Date("2026-12-09T10:00:00Z"),
  };
  const prisma: any = {
    businessMember: {
      findUnique: async ({ where }: any) => {
        const id = where.userId_businessId.userId;
        if (id === "owner-user")
          return { id: "owner-member", role: "BUSINESS_OWNER" };
        if (id === "staff-user") return { id: "staff-member", role: "STAFF" };
        return null;
      },
      findFirst: async ({ where }: any) =>
        where.id === "staff-member" && where.businessId === "business"
          ? { id: "staff-member" }
          : null,
    },
    customer: {
      findUnique: async ({ where }: any) =>
        where.userId === "customer-user" || where.id === "customer"
          ? { id: "customer" }
          : null,
    },
    businessCustomer: {
      findFirst: async ({ where }: any) =>
        profiles.find((profile) =>
          Object.entries(where).every(([key, value]) => profile[key] === value),
        ) ?? null,
      create: async ({ data }: any) => {
        if (
          profiles.some(
            (profile) =>
              profile.businessId === data.businessId &&
              ((data.phone && profile.phone === data.phone) ||
                (data.email && profile.email === data.email)),
          )
        )
          throw { code: "P2002", meta: { target: ["businessId", "email"] } };
        const row = { id: "business-customer", ...data };
        profiles.push(row);
        if (profileRace) {
          profileRace = false;
          throw {
            code: "P2002",
            meta: { target: ["businessId", "userCustomerId"] },
          };
        }
        return row;
      },
      update: async ({ where, data }: any) => {
        const profile = profiles.find(
          (row) =>
            row.businessId === where.businessId_id.businessId &&
            row.id === where.businessId_id.id,
        );
        if (!profile) throw new Error("Unexpected customer profile update");
        for (const [key, value] of Object.entries(data))
          if (value !== undefined) profile[key] = value;
        return profile;
      },
    },
    appointment: {
      findMany: async ({ where }: any) => {
        listWhere = where;
        return [];
      },
      findFirst: async ({ where }: any) =>
        where.id === "appointment" &&
        where.businessId === "business" &&
        (where.customerId === undefined ||
          where.customerId === appointment.customerId) &&
        (where.staffMemberId === undefined ||
          where.staffMemberId === appointment.staffMemberId)
          ? appointment
          : null,
      update: async ({ data }: any) => {
        for (const [key, value] of Object.entries(data)) {
          if (value !== undefined) Object.assign(appointment, { [key]: value });
        }
        return appointment;
      },
      create: async ({ data }: any) => {
        if (options.overlap)
          throw {
            code: "P2004",
            meta: { database_error: "23P01 Appointment_no_staff_overlap" },
          };
        return { id: "created", ...data };
      },
    },
    business: {
      findUnique: async () => ({
        timezone: "UTC",
        isPublic: !options.privateBusiness,
      }),
    },
    staffService: {
      findFirst: async () => ({
        customPrice: "80.00",
        service: { price: "100.00", currency: "TRY" },
      }),
    },
    staffProfileService: {
      findFirst: async () =>
        options.unlinkedStaff
          ? { customPrice: null, service: { price: "100.00", currency: "TRY" } }
          : null,
    },
    staff: {
      findFirst: async () => ({
        id: "staff-profile",
        userId: options.unlinkedStaff ? null : "staff-user",
      }),
    },
    businessSettings: {
      findUnique: async () => ({
        cancellationEnabled: true,
        cancellationWindowMinutes: 60,
      }),
    },
    appointmentStatusHistory: {
      create: async ({ data }: any) => {
        history.push(data);
        return data;
      },
      findMany: async ({ where }: any) =>
        history.filter(
          (item) =>
            item.businessId === where.businessId &&
            item.appointmentId === where.appointmentId,
        ),
    },
    staffWorkingHour: {
      deleteMany: async () => ({}),
      createMany: async () => ({}),
      findMany: async () => [],
    },
    staffTimeOff: {
      findFirst: async () => null,
      create: async ({ data }: any) => ({ id: "time-off", ...data }),
      findMany: async () => [],
      update: async ({ data }: any) => ({ id: "time-off", ...data }),
      deleteMany: async () => ({ count: 1 }),
    },
    $queryRawUnsafe: async () => [],
    $transaction: async (callback: any) => {
      if (options.reassignedBeforeWrite)
        appointment.staffMemberId = "new-staff";
      return callback(prisma);
    },
  };
  const permissions: any = { assertBusinessAccess: async () => undefined };
  const availability: any = {
    calculate: async () =>
      options.unavailable
        ? []
        : [
            {
              startsAt: "2030-01-07T10:00:00.000Z",
              endsAt: "2030-01-07T10:30:00.000Z",
              staffId: "staff-profile",
            },
          ],
  };
  return {
    service: new AppointmentsService(prisma, permissions, availability),
    prisma,
    getListWhere: () => listWhere,
    appointment,
    history,
    profiles,
  };
}

describe("AppointmentsService", () => {
  it("scopes customer and staff appointment lists to ownership", async () => {
    const customerFixture = fixture();
    await customerFixture.service.list(customerUser, "business");
    expect(customerFixture.getListWhere()).toMatchObject({
      customerId: "customer",
    });
    const staffFixture = fixture();
    await staffFixture.service.list(staffUser, "business");
    expect(staffFixture.getListWhere()).toMatchObject({
      staffMemberId: "staff-member",
    });
  });
  it("redacts internal business notes and staff account contact from customer-scoped reads without modifying the record", async () => {
    const { service, prisma, appointment } = fixture();
    vi.spyOn(prisma.appointment, "findMany").mockResolvedValue([appointment]);
    const list = await service.list(customerUser, "business");
    const own = await service.get(customerUser, "business", "appointment");
    for (const row of [list[0], own]) {
      expect(row).not.toHaveProperty("internalNote");
      expect(row?.staffMember).toEqual({ id: "staff-member" });
      expect(row?.customerNote).toBe("synthetic customer request");
    }
    expect(await service.get(owner, "business", "appointment")).toMatchObject({
      internalNote: "synthetic internal note",
      staffMember: { user: { email: "private-staff@example.test" } },
    });
    expect(
      await service.get(staffUser, "business", "appointment"),
    ).toMatchObject({
      internalNote: "synthetic internal note",
    });
    expect(appointment.internalNote).toBe("synthetic internal note");
  });
  it("keeps private business fields out of the owning customer's cancellation receipt", async () => {
    const { service, appointment, history } = fixture();
    const result = await service.cancel(
      customerUser,
      "business",
      "appointment",
      {},
    );
    expect(result).not.toHaveProperty("internalNote");
    expect(result.staffMember).toEqual({ id: "staff-member" });
    expect(appointment.internalNote).toBe("synthetic internal note");
    expect(history).toHaveLength(1);
  });
  it("creates a customer-owned appointment using assignment pricing", async () => {
    const { service } = fixture();
    await expect(
      service.create(customerUser, "business", {
        serviceId: "service",
        locationId: "location",
        staffMemberId: "staff-member",
        startsAt: "2030-01-07T10:00:00.000Z",
      }),
    ).resolves.toMatchObject({
      customerId: "customer",
      locationId: "location",
      price: "80.00",
      currency: "TRY",
      status: "PENDING",
    });
  });
  it("accepts only a self-booking actor for the reserved consultation request", async () => {
    const { service, prisma, history } = fixture();
    const create = vi.spyOn(prisma.appointment, "create");
    const input = {
      serviceId: "service",
      locationId: "location",
      staffMemberId: "staff-member",
      startsAt: "2030-01-07T10:00:00.000Z",
      customerNote: EXPERT_CONSULTATION_NOTE,
    };
    await expect(
      service.create(owner, "business", { ...input, customerId: "customer" }),
    ).rejects.toBeInstanceOf(ForbiddenException);
    expect(create).not.toHaveBeenCalled();
    expect(history).toHaveLength(0);
    await expect(
      service.create(customerUser, "business", { ...input, bookForSelf: true }),
    ).resolves.toMatchObject({
      customerId: "customer",
      customerNote: EXPERT_CONSULTATION_NOTE,
    });
  });
  it.each([owner, staffUser])(
    "prevents a business editor from inventing or erasing the customer consultation request ($role)",
    async (actor) => {
      const { service, appointment, prisma } = fixture();
      const update = vi.spyOn(prisma.appointment, "update");
      for (const startsAt of [undefined, "2030-01-07T10:00:00.000Z"]) {
        appointment.customerNote = "ordinary note";
        await expect(
          service.update(actor, "business", "appointment", {
            startsAt,
            customerNote: EXPERT_CONSULTATION_NOTE,
          }),
        ).rejects.toBeInstanceOf(ForbiddenException);
        expect(appointment.customerNote).toBe("ordinary note");
        appointment.customerNote = EXPERT_CONSULTATION_NOTE;
        await expect(
          service.update(actor, "business", "appointment", {
            startsAt,
            customerNote: "",
          }),
        ).rejects.toBeInstanceOf(ForbiddenException);
        expect(appointment.customerNote).toBe(EXPERT_CONSULTATION_NOTE);
      }
      expect(update).not.toHaveBeenCalled();
      await expect(
        service.update(actor, "business", "appointment", {
          internalNote: "Expert discussion preparation",
        }),
      ).resolves.toMatchObject({
        customerNote: EXPERT_CONSULTATION_NOTE,
        internalNote: "Expert discussion preparation",
      });
    },
  );
  it("commits the confirmed native quote and rejects stale terms before writing CRM or appointment data", async () => {
    const { service, profiles, history } = fixture({ unlinkedStaff: true });
    const booking = {
      serviceId: "service",
      locationId: "location",
      staffMemberId: "staff-profile",
      startsAt: "2030-01-07T10:00:00.000Z",
      bookForSelf: true,
    };
    const quote = {
      price: "100",
      currency: "TRY",
      endsAt: "2030-01-07T10:30:00Z",
    };
    for (const confirmedQuote of [
      { ...quote, price: "99" },
      { ...quote, currency: "EUR" },
      { ...quote, endsAt: "2030-01-07T10:45:00Z" },
    ]) {
      await expect(
        service.create(customerUser, "business", {
          ...booking,
          confirmedQuote,
        }),
      ).rejects.toBeInstanceOf(ConflictException);
    }
    expect(profiles).toHaveLength(0);
    expect(history).toHaveLength(0);
    const hidden = fixture({ privateBusiness: true, unlinkedStaff: true });
    await expect(
      hidden.service.create(customerUser, "business", {
        ...booking,
        confirmedQuote: quote,
      }),
    ).rejects.toBeInstanceOf(ConflictException);
    expect(hidden.profiles).toHaveLength(0);
    await expect(
      service.create(customerUser, "business", {
        ...booking,
        confirmedQuote: quote,
      }),
    ).resolves.toMatchObject({
      price: "100.00",
      currency: "TRY",
      endsAt: new Date(quote.endsAt),
      status: "PENDING",
    });
    expect(history).toHaveLength(1);
  });
  it("binds public booking preparation and completion to the appointment transaction", async () => {
    const { service, prisma, history } = fixture();
    const prepare = vi.fn(async (tx) => {
      expect(tx).toBe(prisma);
      expect(history).toHaveLength(0);
      return null;
    });
    const complete = vi.fn(async (tx, id) => {
      expect(tx).toBe(prisma);
      expect(id).toBe("created");
      expect(history).toHaveLength(1);
    });
    await expect(
      service.create(
        customerUser,
        "business",
        {
          serviceId: "service",
          locationId: "location",
          staffMemberId: "staff-member",
          startsAt: "2030-01-07T10:00:00.000Z",
          bookForSelf: true,
        },
        { prepare, complete },
      ),
    ).resolves.toMatchObject({ id: "created", customerId: "customer" });
    expect(prepare).toHaveBeenCalledTimes(1);
    expect(complete).toHaveBeenCalledTimes(1);
  });

  it("returns only an owned, tenant-scoped replay without creating history", async () => {
    const { service, appointment, history } = fixture();
    const prepare = vi.fn(async () => "appointment");
    const complete = vi.fn(async () => {});
    const booking = {
      serviceId: "service",
      locationId: "location",
      staffMemberId: "staff-member",
      startsAt: "2030-01-07T10:00:00.000Z",
      bookForSelf: true,
    };
    await expect(
      service.create(customerUser, "business", booking, { prepare, complete }),
    ).resolves.toMatchObject({ id: "appointment", customerId: "customer" });
    expect(history).toHaveLength(0);
    appointment.customerId = "different-customer";
    await expect(
      service.create(customerUser, "business", booking, { prepare, complete }),
    ).rejects.toBeInstanceOf(ConflictException);
    expect(complete).not.toHaveBeenCalled();
  });

  it("rejects public hooks without explicit self-booking and unrelated manager customer IDs", async () => {
    const { service, prisma } = fixture();
    const prepare = vi.fn(async () => null);
    const complete = vi.fn(async () => {});
    const booking = {
      serviceId: "service",
      locationId: "location",
      staffMemberId: "staff-member",
      startsAt: "2030-01-07T10:00:00.000Z",
    };
    await expect(
      service.create(customerUser, "business", booking, { prepare, complete }),
    ).rejects.toBeInstanceOf(ForbiddenException);
    expect(prepare).not.toHaveBeenCalled();
    prisma.appointment.findFirst = vi.fn(async () => null);
    await expect(
      service.create(owner, "business", { ...booking, customerId: "customer" }),
    ).rejects.toThrow("Customer not found in this business");
  });

  it("prevents customers from spoofing another customer", async () => {
    await expect(
      fixture().service.create(customerUser, "business", {
        customerId: "other",
        serviceId: "service",
        locationId: "location",
        staffMemberId: "staff-member",
        startsAt: "2030-01-07T10:00:00.000Z",
      }),
    ).rejects.toBeInstanceOf(ForbiddenException);
  });
  it("creates and links a normalized tenant CRM profile during booking", async () => {
    await expect(
      fixture().service.create(customerUser, "business", {
        serviceId: "service",
        locationId: "location",
        staffMemberId: "staff-member",
        startsAt: "2030-01-07T10:00:00.000Z",
        customerProfile: {
          firstName: "Ada",
          lastName: "Lovelace",
          phone: "+90 (555) 111-2233",
          email: "ADA@EXAMPLE.TEST",
        },
      }),
    ).resolves.toMatchObject({ businessCustomerId: "business-customer" });
  });
  it("requires an existing account link before reusing a CRM profile", async () => {
    const appointment = {
      serviceId: "service",
      locationId: "location",
      staffMemberId: "staff-member",
      startsAt: "2030-01-07T10:00:00.000Z",
      customerProfile: {
        firstName: "Ada",
        lastName: "Lovelace",
        email: "ada@example.test",
      },
    };
    const manual = {
      id: "manual-profile",
      businessId: "business",
      userCustomerId: null,
      email: "ada@example.test",
      bookingProfile: false,
    };
    await expect(
      fixture({ profiles: [manual] }).service.create(
        customerUser,
        "business",
        appointment,
      ),
    ).rejects.toBeInstanceOf(ConflictException);
    const linked = {
      id: "linked-profile",
      businessId: "business",
      userCustomerId: "customer",
      bookingProfile: true,
    };
    await expect(
      fixture({ profiles: [linked] }).service.create(
        customerUser,
        "business",
        appointment,
      ),
    ).resolves.toMatchObject({ businessCustomerId: linked.id });
  });
  it("reuses a canonical profile for bookings without inventing contact details", async () => {
    const { service, profiles } = fixture();
    const booking = {
      serviceId: "service",
      locationId: "location",
      staffMemberId: "staff-member",
      startsAt: "2030-01-07T10:00:00.000Z",
    };
    for (let index = 0; index < 2; index++)
      await expect(
        service.create(customerUser, "business", booking),
      ).resolves.toMatchObject({ businessCustomerId: "business-customer" });
    expect(profiles).toEqual([
      expect.objectContaining({
        businessId: "business",
        userCustomerId: "customer",
        bookingProfile: true,
        firstName: undefined,
        lastName: undefined,
        phone: undefined,
        email: undefined,
        marketingConsent: false,
      }),
    ]);
  });

  it("reuses the winning canonical identity after a concurrent profile insert", async () => {
    const { service, profiles } = fixture({ profileRace: true });
    await expect(
      service.create(customerUser, "business", {
        serviceId: "service",
        locationId: "location",
        staffMemberId: "staff-member",
        startsAt: "2030-01-07T10:00:00.000Z",
      }),
    ).resolves.toMatchObject({ businessCustomerId: "business-customer" });
    expect(profiles).toHaveLength(1);
  });

  it("does not overwrite established CRM contact or consent from a booking", async () => {
    const profile = {
      id: "canonical",
      businessId: "business",
      userCustomerId: "customer",
      bookingProfile: true,
      firstName: "Existing",
      lastName: "Name",
      email: "existing@example.test",
      marketingConsent: false,
    };
    const { service, profiles } = fixture({ profiles: [profile] });
    await expect(
      service.create(customerUser, "business", {
        serviceId: "service",
        locationId: "location",
        staffMemberId: "staff-member",
        startsAt: "2030-01-07T10:00:00.000Z",
        customerProfile: {
          firstName: "Other",
          lastName: "Name",
          email: "new@example.test",
          marketingConsent: true,
        },
      }),
    ).resolves.toMatchObject({ businessCustomerId: "canonical" });
    expect(profiles[0]).toMatchObject({
      firstName: "Existing",
      email: "existing@example.test",
      marketingConsent: false,
    });
  });

  it("prevents customers and staff from reading appointments they do not own", async () => {
    const customerFixture = fixture();
    customerFixture.appointment.customerId = "other-customer";
    await expect(
      customerFixture.service.get(customerUser, "business", "appointment"),
    ).rejects.toThrow("Appointment not found");
    const staffFixture = fixture();
    staffFixture.appointment.staffMemberId = "other-member";
    await expect(
      staffFixture.service.get(staffUser, "business", "appointment"),
    ).rejects.toThrow("Appointment not found");
  });
  it("rejects invalid status transitions", async () => {
    const { service, appointment, history } = fixture();
    appointment.status = "COMPLETED";
    await expect(
      service.update(owner, "business", "appointment", { status: "CONFIRMED" }),
    ).rejects.toBeInstanceOf(ConflictException);
    expect(history).toEqual([]);
  });
  it("allows a manager to apply a valid status transition", async () => {
    const current = fixture();
    current.appointment.status = "CHECKED_IN";
    await expect(
      current.service.update(owner, "business", "appointment", {
        status: "IN_PROGRESS",
      }),
    ).resolves.toMatchObject({
      status: "IN_PROGRESS",
      serviceStartedAt: expect.any(Date),
    });
    expect(current.history).toMatchObject([
      { fromStatus: "CHECKED_IN", toStatus: "IN_PROGRESS" },
    ]);
  });
  it("rechecks staff access after the appointment write lock is acquired", async () => {
    const { service } = fixture({ reassignedBeforeWrite: true });
    await expect(
      service.update(staffUser, "business", "appointment", {
        startsAt: "2030-01-07T10:00:00.000Z",
      }),
    ).rejects.toBeInstanceOf(ForbiddenException);
  });
  it("rejects status changes by staff whose assignment ended before the write", async () => {
    const { service, history } = fixture({ reassignedBeforeWrite: true });
    await expect(
      service.changeStatus(staffUser, "business", "appointment", "CHECKED_IN"),
    ).rejects.toBeInstanceOf(ForbiddenException);
    expect(history).toHaveLength(0);
  });
  it("rejects cancellation by staff whose assignment ended before the write", async () => {
    const { service, history } = fixture({ reassignedBeforeWrite: true });
    await expect(
      service.cancel(staffUser, "business", "appointment", {}),
    ).rejects.toBeInstanceOf(ForbiddenException);
    expect(history).toHaveLength(0);
  });
  it("reschedules atomically and refreshes the service snapshot", async () => {
    await expect(
      fixture().service.update(owner, "business", "appointment", {
        locationId: "location",
        staffMemberId: "staff-member",
        serviceId: "service",
        startsAt: "2030-01-07T10:00:00.000Z",
        customerNote: "New time",
      }),
    ).resolves.toMatchObject({
      startsAt: new Date("2030-01-07T10:00:00.000Z"),
      endsAt: new Date("2030-01-07T10:30:00.000Z"),
      price: "80.00",
      customerNote: "New time",
    });
  });
  it("clears the old staff membership when moving to an unlinked profile", async () => {
    const { service } = fixture({ unlinkedStaff: true });
    await expect(
      service.update(owner, "business", "appointment", {
        staffMemberId: "staff-profile",
        startsAt: "2030-01-07T10:00:00.000Z",
      }),
    ).resolves.toMatchObject({ staffId: "staff-profile", staffMemberId: null });
  });
  it("reschedules using the existing profile when there is no legacy membership", async () => {
    const { service, appointment } = fixture({ unlinkedStaff: true });
    appointment.staffId = "staff-profile";
    appointment.staffMemberId = null;
    await expect(
      service.update(owner, "business", "appointment", {
        startsAt: "2030-01-07T10:00:00.000Z",
      }),
    ).resolves.toMatchObject({
      staffId: "staff-profile",
      locationId: "location",
    });
  });
  it("rejects a reschedule when the recalculated slot is unavailable", async () => {
    await expect(
      fixture({ unavailable: true }).service.update(
        owner,
        "business",
        "appointment",
        { startsAt: "2030-01-07T10:00:00.000Z" },
      ),
    ).rejects.toThrow("reschedule slot is unavailable");
  });
  it("allows an owning customer to cancel and records the actor", async () => {
    const { service, history } = fixture();
    await expect(
      service.cancel(customerUser, "business", "appointment", {
        reason: "Changed plans",
      }),
    ).resolves.toMatchObject({
      status: "CANCELLED",
      cancelledById: "customer-user",
      cancelledAt: expect.any(Date),
    });
    expect(history).toMatchObject([
      {
        fromStatus: "CONFIRMED",
        toStatus: "CANCELLED",
        changedById: "customer-user",
        reason: "Changed plans",
      },
    ]);
  });
  it("retries a confirmed serialization rollback during cancellation exactly once, preserving history", async () => {
    const { service, prisma, history } = fixture();
    const transaction = vi
      .spyOn(prisma, "$transaction")
      .mockRejectedValueOnce({ code: "P2034" });
    await expect(
      service.cancel(customerUser, "business", "appointment", {
        reason: "Changed plans",
      }),
    ).resolves.toMatchObject({ status: "CANCELLED" });
    expect(transaction).toHaveBeenCalledTimes(2);
    expect(history).toHaveLength(1);
  });
  it("does not retry an ambiguous appointment transition timeout or an exhausted rollback", async () => {
    const { service, prisma, history } = fixture();
    const transaction = vi
      .spyOn(prisma, "$transaction")
      .mockRejectedValue({ code: "P2028" });
    const cancel = () =>
      service.cancel(customerUser, "business", "appointment", {});
    await expect(cancel()).rejects.toMatchObject({ code: "P2028" });
    expect(transaction).toHaveBeenCalledTimes(1);
    transaction.mockClear().mockRejectedValue({ code: "P2034" });
    await expect(cancel()).rejects.toMatchObject({
      response: {
        statusCode: 409,
        code: "APPOINTMENT_TRANSITION_TRANSACTION_CONFLICT",
      },
    });
    expect(transaction).toHaveBeenCalledTimes(3);
    expect(history).toHaveLength(0);
  });
  it("does not expose or update lifecycle data across tenants", async () => {
    const current = fixture();
    await expect(
      current.service.changeStatus(
        owner,
        "other-business",
        "appointment",
        "CONFIRMED",
      ),
    ).rejects.toThrow("Appointment not found");
    await expect(
      current.service.statusHistory(
        customerUser,
        "business",
        "other-appointment",
      ),
    ).rejects.toThrow("Appointment not found");
  });
  it("distinguishes repeated rollbacks from a booked slot and never retries a timeout", async () => {
    const { service, prisma } = fixture();
    const transaction = vi.spyOn(prisma, "$transaction");
    const create = () =>
      service.create(customerUser, "business", {
        serviceId: "service",
        locationId: "location",
        staffMemberId: "staff-member",
        startsAt: "2030-01-07T10:00:00.000Z",
      });
    transaction.mockRejectedValue({ code: "P2034" });
    await expect(create()).rejects.toMatchObject({
      response: { statusCode: 409, code: "BOOKING_TRANSACTION_CONFLICT" },
    });
    expect(transaction).toHaveBeenCalledTimes(3);
    transaction.mockClear().mockRejectedValue({ code: "P2028" });
    await expect(create()).rejects.toMatchObject({ code: "P2028" });
    expect(transaction).toHaveBeenCalledTimes(1);
  });
  it("maps a concurrent database exclusion violation to 409", async () => {
    await expect(
      fixture({ overlap: true }).service.create(customerUser, "business", {
        serviceId: "service",
        locationId: "location",
        staffMemberId: "staff-member",
        startsAt: "2030-01-07T10:00:00.000Z",
      }),
    ).rejects.toThrow("booked concurrently");
  });
  it("validates and supports multiple staff working intervals", async () => {
    const { service } = fixture();
    await expect(
      service.replaceStaffHours(owner, "business", "staff-member", {
        hours: [
          { dayOfWeek: "MONDAY", startTime: "09:00", endTime: "13:00" },
          { dayOfWeek: "MONDAY", startTime: "14:00", endTime: "19:00" },
        ],
      }),
    ).resolves.toEqual([]);
    await expect(
      service.replaceStaffHours(owner, "business", "staff-member", {
        hours: [{ dayOfWeek: "MONDAY", startTime: "19:00", endTime: "09:00" }],
      }),
    ).rejects.toThrow("start must be before end");
  });
  it("records time-off type and authenticated creator server-side", async () => {
    await expect(
      fixture().service.addTimeOff(owner, "business", "staff-profile", {
        startsAt: "2030-01-07T12:00:00.000Z",
        endsAt: "2030-01-07T13:00:00.000Z",
        type: "BREAK",
        reason: "Lunch",
      }),
    ).resolves.toMatchObject({
      staffId: "staff-profile",
      type: "BREAK",
      createdByUserId: "owner-user",
    });
  });

  it("serializes overlapping time-off requests before checking committed intervals", async () => {
    const { service, prisma } = fixture();
    const slots: Array<{ id: string }> = [];
    const lock = vi.fn();
    let pending = Promise.resolve();
    prisma.$transaction = vi.fn(async (run, options) => {
      expect(options.isolationLevel).toBe("ReadCommitted");
      let release: (() => void) | undefined;
      try {
        return await run({
          $queryRawUnsafe: async (query: string, key: string) => {
            lock(query, key);
            const previous = pending;
            pending = new Promise<void>((resolve) => {
              release = resolve;
            });
            await previous;
          },
          staffTimeOff: {
            findFirst: async () => slots[0] ?? null,
            create: async () => {
              const slot = { id: "time-off" };
              slots.push(slot);
              return slot;
            },
          },
        });
      } finally {
        release?.();
      }
    });
    const range = {
      startsAt: "2030-01-07T12:00:00.000Z",
      endsAt: "2030-01-07T13:00:00.000Z",
    };
    const outcomes = await Promise.allSettled([
      service.addTimeOff(owner, "business", "staff-profile", range),
      service.addTimeOff(owner, "business", "staff-profile", range),
    ]);
    expect(outcomes.map(({ status }) => status)).toEqual([
      "fulfilled",
      "rejected",
    ]);
    expect(outcomes[1]).toMatchObject({
      reason: expect.any(ConflictException),
    });
    expect(slots).toHaveLength(1);
    expect(lock.mock.calls.map(([, key]) => key)).toEqual([
      "business:time-off:staff-profile",
      "business:time-off:staff-profile",
    ]);
  });

  it("locks time-off edits and deletes and scopes both writes to the same target", async () => {
    const { service, prisma } = fixture();
    const where = {
      id: "time-off",
      businessId: "business",
      staffId: "staff-profile",
    };
    const calls: string[] = [];
    prisma.$queryRawUnsafe = vi.fn(async () => {
      calls.push("lock");
    });
    prisma.staffTimeOff.findFirst = vi.fn(async ({ where: lookup }) =>
      lookup.id === "time-off"
        ? {
            startsAt: new Date("2030-01-07T12:00:00Z"),
            endsAt: new Date("2030-01-07T13:00:00Z"),
          }
        : null,
    );
    prisma.staffTimeOff.update = vi.fn(async () => {
      calls.push("update");
    });
    prisma.staffTimeOff.deleteMany = vi.fn(async () => {
      calls.push("delete");
      return { count: 1 };
    });
    await service.updateTimeOff(
      owner,
      "business",
      "staff-profile",
      "time-off",
      {
        endsAt: "2030-01-07T14:00:00Z",
      },
    );
    await service.deleteTimeOff(owner, "business", "staff-profile", "time-off");
    expect(calls).toEqual(["lock", "update", "lock", "delete"]);
    expect(prisma.staffTimeOff.update).toHaveBeenCalledWith(
      expect.objectContaining({ where }),
    );
    expect(prisma.staffTimeOff.deleteMany).toHaveBeenCalledWith({ where });
  });
});

describe("web appointment operation guards", () => {
  it("checks the exact displayed status and revision under the existing write lock", async () => {
    const { service, appointment, history } = fixture();
    await expect(
      service.changeStatus(
        owner,
        "business",
        "appointment",
        "CHECKED_IN",
        undefined,
        "PENDING",
        appointment.updatedAt.toISOString(),
      ),
    ).rejects.toThrow("Appointment changed");
    await expect(
      service.changeStatus(
        owner,
        "business",
        "appointment",
        "CHECKED_IN",
        undefined,
        "CONFIRMED",
        "2026-12-08T10:00:00.000Z",
      ),
    ).rejects.toThrow("Appointment changed");
    expect(history).toHaveLength(0);
    await expect(
      service.changeStatus(
        owner,
        "business",
        "appointment",
        "CHECKED_IN",
        undefined,
        "CONFIRMED",
        appointment.updatedAt.toISOString(),
      ),
    ).resolves.toMatchObject({ status: "CHECKED_IN" });
    expect(history).toHaveLength(1);
  });
  it("requires both optimistic guard fields", async () => {
    const { service, history } = fixture();
    await expect(
      service.changeStatus(
        owner,
        "business",
        "appointment",
        "CHECKED_IN",
        undefined,
        "CONFIRMED",
      ),
    ).rejects.toThrow("Both expected");
    expect(history).toHaveLength(0);
  });
  it("scopes day appointments to the assigned staff and exact business-local day", async () => {
    const { service, getListWhere } = fixture();
    await expect(
      service.businessDay(staffUser, "business", "2026-12-09"),
    ).resolves.toMatchObject({
      businessId: "business",
      day: "2026-12-09",
      items: [],
      nextCursor: null,
    });
    expect(getListWhere()).toMatchObject({
      businessId: "business",
      staffMemberId: "staff-member",
      startsAt: {
        gte: new Date("2026-12-09T00:00:00Z"),
        lt: new Date("2026-12-10T00:00:00Z"),
      },
    });
  });
  it("rejects invalid days and missing scoped cursors", async () => {
    const { service } = fixture();
    await expect(
      service.businessDay(owner, "business", "2026-02-30"),
    ).rejects.toThrow("Invalid business day");
    await expect(
      service.businessDay(owner, "business", "2026-12-09", "foreign"),
    ).rejects.toThrow("cursor not found");
  });
});
