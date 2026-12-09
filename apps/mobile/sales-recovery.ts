// Shared platform-independent financial contract.
import { salesRecovery } from "@beauty-platform/types";
export const {
  parseSalesCommand,
  parseSalesRecovery,
  readSalesRecovery,
  resumeSalesRecovery,
  cancelSalesRecovery,
  submitSalesRecovery,
  createRecoveredTicket,
  submitStaffRecovery,
} = salesRecovery;
export type StaffRecoveryCommand = salesRecovery.StaffRecoveryCommand;
export type SalesCommand = salesRecovery.SalesCommand;
export type SalesRecovery = salesRecovery.SalesRecovery;
