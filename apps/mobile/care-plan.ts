import { privateCare } from "@beauty-platform/types";
export type Area = privateCare.Area;
export type Selection = privateCare.Selection;
export type Plan = privateCare.Plan;
export type Plans = privateCare.Plans;
export const {
  areas,
  included,
  toggleArea,
  planError,
  previousCareDates,
  careDates,
  sessionChange,
  careHistory,
} = privateCare;
