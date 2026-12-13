// Single platform-independent financial contract.
import { financialReconciliation } from "@beauty-platform/types";
export const {
  parseRevenueSummary,
  readRevenueSummary,
  parseComparison,
  compareTender,
} = financialReconciliation;
export type RevenueSummary = financialReconciliation.RevenueSummary;
export type ComparisonInput = financialReconciliation.ComparisonInput;
export type Comparison = financialReconciliation.Comparison;
