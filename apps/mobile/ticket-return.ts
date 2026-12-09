// Shared platform-independent financial contract.
import { ticketReturn } from "@beauty-platform/types";
export const {
  parseRefundEvidence,
  validateReturn,
  readRefundEvidence,
  writeTicketReturn,
} = ticketReturn;
export type ReturnCommand = ticketReturn.ReturnCommand;
export type RefundEvidence = ticketReturn.RefundEvidence;
