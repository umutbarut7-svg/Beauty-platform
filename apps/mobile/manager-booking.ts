import {
  businessAppointments as a,
  type MvpApiClient,
} from "@beauty-platform/types";

export type PendingManagerBooking = { command: a.BookingCommand; day: string };
export type ManagerBookingStore = Map<string, PendingManagerBooking>;

export function managerBookingScope(actorId: string, businessId: string) {
  return JSON.stringify([actorId, businessId]);
}

// A lost response must keep the same immutable request for this actor and
// business, including after changing screens. Never retry with a new ID.
export async function sendManagerBooking(
  api: Pick<MvpApiClient, "request">,
  actorId: string,
  businessId: string,
  store: ManagerBookingStore,
  pending: PendingManagerBooking,
) {
  if (pending.command.businessId !== businessId)
    throw new Error("Booking scope mismatch");
  const scope = managerBookingScope(actorId, businessId);
  const existing = store.get(scope);
  if (existing && JSON.stringify(existing) !== JSON.stringify(pending))
    throw new Error("Confirm the existing booking request first");
  const saved = existing ?? pending;
  store.set(scope, saved);
  const receipt = await a.postBooking(api, businessId, saved.command);
  if (store.get(scope) === saved) store.delete(scope);
  return receipt;
}
