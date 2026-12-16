import type { B2BQuote } from "@beauty-platform/types";

/** A quote is not an order until the server confirms an order record. */
export function visibleB2BRecords<T extends Pick<B2BQuote, "orderRecordedAt">>(
  rows: readonly T[],
  ordersOnly: boolean,
) {
  return ordersOnly ? rows.filter((row) => !!row.orderRecordedAt) : [...rows];
}
