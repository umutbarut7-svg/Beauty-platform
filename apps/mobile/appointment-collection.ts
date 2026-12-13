// Shared platform-independent financial contract.
import { appointmentCollection } from "@beauty-platform/types";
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
