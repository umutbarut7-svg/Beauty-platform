import { DateTime, Interval } from "luxon";
import type { PrismaService } from "../database/prisma.service.js";
type Window = {
  staffId: string | null;
  businessMemberId: string | null;
  startsAt: Date;
  endsAt: Date;
};
type Hours = Pick<Window, "staffId" | "businessMemberId"> & {
  startTime: string;
  endTime: string;
};
export function dayCapacity(
  day: DateTime,
  profiles: { id: string; userId: string | null }[],
  members: { id: string; userId: string }[],
  open: { openTime: string | null; closeTime: string | null }[],
  hours: Hours[],
  leave: Window[],
  visits: Window[],
) {
  const time = (a: string | null, b: string | null) => {
    if (!a || !b || a >= b) return [];
    const at = (t: string) =>
      DateTime.fromISO(day.toISODate() + "T" + t, { zone: day.zone });
    const x = at(a),
      y = at(b);
    return x.toFormat("HH:mm") === a && y.toFormat("HH:mm") === b
      ? [Interval.fromDateTimes(x, y)]
      : [];
  };
  const business = Interval.merge(
    open.flatMap((h) => time(h.openTime, h.closeTime)),
  );
  let scheduled = 0,
    booked = 0;
  for (const profile of profiles) {
    const member = members.find((m) => m.userId === profile.userId);
    const own = (x: Pick<Window, "staffId" | "businessMemberId">) =>
      x.staffId === profile.id ||
      !!(member && x.businessMemberId === member.id);
    const spans = (items: Window[]) =>
      Interval.merge(
        items
          .filter(own)
          .map((x) => Interval.fromDateTimes(x.startsAt, x.endsAt)),
      );
    const off = spans(leave),
      appointments = spans(visits);
    for (const shift of Interval.merge(
      hours.filter(own).flatMap((h) => time(h.startTime, h.endTime)),
    )) {
      for (const range of business) {
        const overlap = shift.intersection(range);
        if (!overlap) continue;
        for (const available of overlap.difference(...off)) {
          scheduled += available.length();
          for (const event of appointments)
            booked += available.intersection(event)?.length() ?? 0;
        }
      }
    }
  }
  return { scheduled, booked };
}
export async function readCapacity(db: PrismaService, businessId: string) {
  const business = await db.business.findUnique({
    where: { id: businessId },
    select: { timezone: true },
  });
  if (!business) return null;
  const day = DateTime.now().setZone(business.timezone).startOf("day");
  if (!day.isValid) return null;
  const dayOfWeek = day.setLocale("en").toFormat("cccc").toUpperCase();
  const window = {
    businessId,
    startsAt: { lt: day.plus({ days: 1 }).toJSDate() },
    endsAt: { gt: day.toJSDate() },
  };
  const [profiles, members, open, hours, leave, visits] = await Promise.all([
    db.staff.findMany({
      where: { businessId, isActive: true, acceptsBookings: true },
      select: { id: true, userId: true },
    }),
    db.businessMember.findMany({
      where: { businessId },
      select: { id: true, userId: true },
    }),
    db.workingHour.findMany({
      where: { businessId, branchId: null, dayOfWeek, isOpen: true },
      select: { openTime: true, closeTime: true },
    }),
    db.staffWorkingHour.findMany({
      where: { businessId, dayOfWeek, isActive: true },
      select: {
        staffId: true,
        businessMemberId: true,
        startTime: true,
        endTime: true,
      },
    }),
    db.staffTimeOff.findMany({
      where: window,
      select: {
        staffId: true,
        businessMemberId: true,
        startsAt: true,
        endsAt: true,
      },
    }),
    db.appointment.findMany({
      where: {
        ...window,
        status: {
          in: [
            "PENDING",
            "CONFIRMED",
            "CHECKED_IN",
            "IN_PROGRESS",
            "COMPLETED",
          ],
        },
      },
      select: {
        staffId: true,
        staffMemberId: true,
        startsAt: true,
        endsAt: true,
      },
    }),
  ]);
  return {
    businessId,
    day: day.toISODate(),
    ...dayCapacity(
      day,
      profiles,
      members,
      open,
      hours,
      leave,
      visits.map(
        (
          x: Omit<Window, "businessMemberId"> & {
            staffMemberId: string | null;
          },
        ) => ({ ...x, businessMemberId: x.staffMemberId }),
      ),
    ),
  };
}
