// Shared platform-independent financial contract.
import {
  ApiError,
  appointmentCollection,
  type MvpApiClient,
} from "@beauty-platform/types";
import { readSalesRecovery } from "./sales-recovery";
export const {
  METHODS,
  parseCollection,
  parseTicket,
  readAppointmentCollection,
  writeCollection,
} = appointmentCollection;
export type Method = appointmentCollection.Method;
export type CollectionScope = appointmentCollection.CollectionScope;
export type CollectionSnapshot = appointmentCollection.CollectionSnapshot;
export type CollectionCommand = appointmentCollection.CollectionCommand;

export async function readAppointmentCheckout(
  api: Pick<MvpApiClient, "request">,
  scope: Extract<CollectionScope, { appointmentId: string }>,
  actorId: string,
) {
  const [collection, journal] = await Promise.allSettled([
    readAppointmentCollection(api, scope),
    readSalesRecovery(api, scope.businessId, actorId),
  ]);
  if (
    journal.status === "rejected" &&
    journal.reason instanceof ApiError &&
    journal.reason.status === 401
  )
    throw journal.reason;
  if (collection.status === "rejected") throw collection.reason;
  return {
    collection: collection.value,
    journal: journal.status === "fulfilled" ? journal.value : null,
  };
}
