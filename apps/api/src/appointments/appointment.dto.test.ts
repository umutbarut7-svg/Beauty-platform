import "reflect-metadata";
import { validate } from "class-validator";
import { plainToInstance } from "class-transformer";
import { describe, expect, it } from "vitest";
import {
  AvailabilityQueryDto,
  CreateAppointmentDto,
  ReplaceStaffWorkingHoursDto,
  UpdateAppointmentStatusDto,
} from "./appointment.dto.js";

describe("appointment DTO validation", () => {
  it("requires complete, valid terms when a customer quote is attached", async () => {
    const booking = {
      locationId: "location",
      serviceId: "service",
      staffMemberId: "staff",
      startsAt: "2030-01-07T10:00:00Z",
      bookForSelf: true,
    };
    const quote = {
      price: "125.50",
      currency: "TRY",
      endsAt: "2030-01-07T10:45:00Z",
    };
    expect(
      await validate(
        plainToInstance(CreateAppointmentDto, {
          ...booking,
          confirmedQuote: quote,
        }),
      ),
    ).toEqual([]);
    for (const confirmedQuote of [
      null,
      { ...quote, price: "1e3" },
      { price: "125.50" },
    ])
      expect(
        (
          await validate(
            plainToInstance(CreateAppointmentDto, {
              ...booking,
              confirmedQuote,
            }),
          )
        ).map((error) => error.property),
      ).toContain("confirmedQuote");
  });
  it("rejects invalid timestamps and resource identifiers", async () => {
    const dto = Object.assign(new CreateAppointmentDto(), {
      serviceId: "../service",
      staffMemberId: "staff",
      startsAt: "not-a-date",
    });
    expect((await validate(dto)).map((error) => error.property)).toEqual(
      expect.arrayContaining(["serviceId", "startsAt"]),
    );
  });
  it("rejects malformed availability dates", async () => {
    const dto = Object.assign(new AvailabilityQueryDto(), {
      serviceId: "service",
      staffMemberId: "staff",
      date: "2030-13-99",
    });
    expect(await validate(dto)).not.toHaveLength(0);
  });
  it("rejects duplicate staff working intervals", async () => {
    const interval = {
      dayOfWeek: "MONDAY",
      startTime: "09:00",
      endTime: "12:00",
    };
    const dto = Object.assign(new ReplaceStaffWorkingHoursDto(), {
      hours: [interval, interval],
    });
    expect(await validate(dto)).not.toHaveLength(0);
  });
  it("rejects unknown lifecycle statuses", async () => {
    const dto = Object.assign(new UpdateAppointmentStatusDto(), {
      status: "REOPENED",
    });
    expect(await validate(dto)).not.toHaveLength(0);
  });
});
