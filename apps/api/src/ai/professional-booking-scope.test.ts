import { describe, expect, it } from "vitest";
import { professionalBookingScope } from "./professional-booking-scope.js";

describe("professional booking scope", () => {
  const scope = () =>
    professionalBookingScope(
      "business",
      "appointment",
      "user",
      "staff",
      "member",
    );

  it("always scopes the booking to an active business and exact appointment", () => {
    expect(scope()).toMatchObject({
      id: "appointment",
      businessId: "business",
      business: { status: "ACTIVE" },
    });
  });

  it("requires an active modern staff assignment", () => {
    expect(scope().OR[0]).toEqual({
      staffId: "staff",
      staff: {
        id: "staff",
        businessId: "business",
        userId: "user",
        isActive: true,
      },
      OR: [
        { staffMemberId: null },
        {
          staffMemberId: "member",
          staffMember: {
            id: "member",
            businessId: "business",
            userId: "user",
          },
        },
      ],
    });
  });

  it("permits legacy member assignment only without a modern assignment", () => {
    expect(scope().OR[1]).toEqual({
      staffId: null,
      staffMemberId: "member",
      staffMember: {
        id: "member",
        businessId: "business",
        userId: "user",
      },
    });
  });

  it("rejects absent staff or member identity", () => {
    expect(() => professionalBookingScope("a", "b", "c", "", "d")).toThrow(
      RangeError,
    );
    expect(() => professionalBookingScope("a", "b", "c", "d", "")).toThrow(
      RangeError,
    );
  });
});
