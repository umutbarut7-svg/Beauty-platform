// Single platform-independent financial contract.
import { dailyClose } from "@beauty-platform/types";
export const {
  TENDERS,
  validDay,
  parseDailyClose,
  readDailyClose,
  dailyTenderBreakdown,
} = dailyClose;
export type DailyReport = dailyClose.DailyReport;
