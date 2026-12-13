// Single platform-independent financial contract.
import { staffFinance } from "@beauty-platform/types";
export const {
  parseStaffReport,
  readStaffReport,
  parseEarning,
  readEarnings,
  writeStaffCommand,
} = staffFinance;
export type StaffReport = staffFinance.StaffReport;
export type Earning = staffFinance.Earning;
export type StaffCommand = staffFinance.StaffCommand;
