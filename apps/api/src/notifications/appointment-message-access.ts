import type { Prisma } from "@prisma/client";

export function appointmentMessagingEnabled() {
  return process.env.ORZELL_APPOINTMENT_MESSAGING_ENABLED === "true";
}

export function appointmentStaffScope(
  userId: string,
): Prisma.AppointmentWhereInput {
  return {
    OR: [
      { staffId: null, staffMember: { userId } },
      {
        staff: { userId, isActive: true },
        OR: [{ staffMemberId: null }, { staffMember: { userId } }],
      },
    ],
  };
}

export function assignedAppointmentStaff(appointment: {
  staffMember: { userId: string } | null;
  staff: { userId: string | null; isActive: boolean } | null;
}) {
  const member = appointment.staffMember?.userId;
  if (!appointment.staff) return member ?? null;
  const staff = appointment.staff;
  return staff.isActive && staff.userId && (!member || member === staff.userId)
    ? staff.userId
    : null;
}

export function conversationAudience(
  userId: string,
): Prisma.ConversationWhereInput {
  if (!appointmentMessagingEnabled()) return { appointmentId: null };
  return {
    OR: [
      { appointmentId: null },
      {
        appointment: {
          business: { status: "ACTIVE" },
          OR: [{ customer: { userId } }, appointmentStaffScope(userId)],
        },
      },
    ],
  };
}
