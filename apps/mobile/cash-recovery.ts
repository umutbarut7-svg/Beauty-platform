// Shared platform-independent recovery contract.
import { cashRecovery } from "@beauty-platform/types";
export const {
  parseRecoveryCommand,
  parseRecovery,
  readCashRecovery,
  prepareRecovery,
  executeRecovery,
  cancelRecovery,
} = cashRecovery;
export type Recovery = cashRecovery.Recovery;
export type RecoveryCommand = cashRecovery.RecoveryCommand;
