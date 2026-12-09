// Single platform-independent financial contract.
import { financialCash } from "@beauty-platform/types";
export const {
  resourceId,
  object,
  minor,
  currencyCode,
  parseCashShift,
  parseCashDesk,
  readCashDesk,
  tryMinor,
  writeCashCommand,
  writeCashMovement,
  readCashMovements,
} = financialCash;
export type CashSnapshot = financialCash.CashSnapshot;
export type CashCommand = financialCash.CashCommand;
export type CashMovementCommand = financialCash.CashMovementCommand;
