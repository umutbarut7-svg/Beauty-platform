import { ConflictException, ForbiddenException } from "@nestjs/common";
import { createHash } from "node:crypto";
import type { Prisma } from "@prisma/client";
import type { AuthenticatedUser } from "./auth/auth.types.js";

type CheckoutDatabase = Pick<
  Prisma.TransactionClient,
  "crmCreateReceipt" | "appointment"
>;
const operations = [
  "CUSTOMER_PICKUP_PENDING",
  "CUSTOMER_BOOKING_PENDING",
] as const;
type Kind = "pickup" | "booking";
const operation = (kind: Kind) =>
  kind === "pickup" ? operations[0] : operations[1];
const hash = (values: string[]) =>
  createHash("sha256").update(JSON.stringify(values)).digest("hex");
function buyer(user: AuthenticatedUser) {
  if (user.role !== "CUSTOMER")
    throw new ForbiddenException("Customer account required");
  return user.id;
}

// Reserve an unread receipt in the SAME transaction as the order. The
// business/key uniqueness constraint arbitrates different devices, even when
// a new installation has no local key. A conflict rolls back the entire write.
export async function rememberCheckout(
  tx: CheckoutDatabase,
  user: AuthenticatedUser,
  businessId: string,
  kind: Kind,
  requestId: string,
  resultId: string,
) {
  const actorId = buyer(user);
  const requestHash = hash([actorId, businessId, kind, requestId]);
  const common = { businessId, actorId, requestHash, resultId };
  const data = [
    {
      ...common,
      key: "checkout:" + hash([actorId, kind]),
      operation: operation(kind) as string,
    },
  ];
  // ProductOrder already has a permanent unique customer/request key.
  if (kind === "booking")
    data.push({
      ...common,
      key: "self-booking:" + requestHash,
      operation: "CUSTOMER_BOOKING_KEY",
    });
  const inserted = await tx.crmCreateReceipt.createMany({
    data,
    skipDuplicates: true,
  });
  if (inserted.count !== data.length)
    throw new ConflictException("Review the previous checkout");
}

export async function unreadCheckouts(
  db: CheckoutDatabase,
  user: AuthenticatedUser,
) {
  const actorId = buyer(user);
  const rows = await db.crmCreateReceipt.findMany({
    where: { actorId, operation: { in: [...operations] } },
    orderBy: [{ createdAt: "asc" }, { businessId: "asc" }, { key: "asc" }],
    take: 6,
    select: {
      businessId: true,
      resultId: true,
      operation: true,
      createdAt: true,
      business: { select: { name: true } },
    },
  });
  const items = await Promise.all(
    rows.slice(0, 5).map(async (row) => {
      const { businessId, resultId: id } = row;
      const common = {
        businessId,
        id,
        businessName: row.business.name,
        createdAt: row.createdAt,
      };
      if (row.operation === operations[0])
        return { ...common, kind: "pickup" as const };
      const booking = await db.appointment.findFirst({
        where: { businessId, id, customer: { userId: actorId } },
        select: {
          startsAt: true,
          endsAt: true,
          status: true,
          serviceId: true,
          staffId: true,
          locationId: true,
          bookingLabel: true,
          service: { select: { name: true } },
          staff: { select: { firstName: true } },
          price: true,
          currency: true,
          requestedProducts: true,
          bookingTimezone: true,
          business: { select: { timezone: true } },
        },
      });
      if (!booking) throw new ConflictException("Booking unavailable");
      return {
        ...common,
        kind: "booking" as const,
        startsAt: booking.startsAt,
        endsAt: booking.endsAt,
        status: booking.status,
        serviceId: booking.serviceId,
        staffId: booking.staffId,
        locationId: booking.locationId,
        service: booking.bookingLabel ?? booking.service.name,
        staff: booking.staff?.firstName ?? null,
        servicePrice: booking.price.toFixed(2),
        currency: booking.currency,
        products: booking.requestedProducts ?? [],
        timezone: booking.bookingTimezone ?? booking.business.timezone,
      };
    }),
  );
  return { items, more: rows.length > 5 };
}

// Acknowledging a displayed result can only dismiss this exact pointer.
// Never alter orders, appointments, ledger entries or permanent request keys.
export async function acknowledgeCheckout(
  db: CheckoutDatabase,
  user: AuthenticatedUser,
  businessId: string,
  kind: Kind,
  resultId: string,
) {
  const actorId = buyer(user);
  const result = await db.crmCreateReceipt.deleteMany({
    where: {
      actorId,
      businessId,
      key: "checkout:" + hash([actorId, kind]),
      operation: operation(kind),
      resultId,
    },
  });
  return { acknowledged: result.count === 1 };
}
