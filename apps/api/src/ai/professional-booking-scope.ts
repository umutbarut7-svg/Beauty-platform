export function professionalBookingScope(
  businessId: string,
  appointmentId: string,
  userId: string,
  staffId: string,
  memberId: string,
) {
  if (
    [businessId, appointmentId, userId, staffId, memberId].some(
      (value) => !value.trim(),
    )
  )
    throw new RangeError("Invalid professional booking scope");

  const member = { businessId, userId, id: memberId };

  return {
    id: appointmentId,
    businessId,
    business: { status: "ACTIVE" as const },
    OR: [
      {
        staffId,
        staff: { id: staffId, businessId, userId, isActive: true },
        OR: [
          { staffMemberId: null },
          { staffMemberId: memberId, staffMember: member },
        ],
      },
      {
        staffId: null,
        staffMemberId: memberId,
        staffMember: member,
      },
    ],
  };
}
