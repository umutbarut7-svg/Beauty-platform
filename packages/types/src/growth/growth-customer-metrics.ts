export type BookingSummary = {
  since: string;
  until: string;
  bookings: string;
  customers: string;
  firstObservedCustomers: string;
};
export function parseBookingSummary(input: unknown): BookingSummary | null {
  if (!input || typeof input !== "object") return null;
  const r = input as Record<string, unknown>;
  const count = (v: unknown): v is string =>
    typeof v === "string" && /^(0|[1-9][0-9]{0,18})$/.test(v);
  const date = (v: unknown): v is string =>
    typeof v === "string" && Number.isFinite(Date.parse(v));
  if (
    r.metric !== "COMPLETED_BOOKINGS" ||
    !date(r.since) ||
    !date(r.until) ||
    Date.parse(r.until) - Date.parse(r.since) !== 30 * 86400000 ||
    !count(r.bookings) ||
    !count(r.customers) ||
    !count(r.firstObservedCustomers)
  )
    return null;
  const le = (a: string, b: string) =>
    a.length < b.length || (a.length === b.length && a <= b);
  if (
    !le(r.firstObservedCustomers, r.customers) ||
    !le(r.customers, r.bookings)
  )
    return null;
  return {
    since: r.since,
    until: r.until,
    bookings: r.bookings,
    customers: r.customers,
    firstObservedCustomers: r.firstObservedCustomers,
  };
}

export type Retention = {
  since: string;
  boundary: string;
  until: string;
  cohort: number;
  returned: number;
  notReturnedInWindow: number;
};
export function parseRetentionSummary(input: unknown): Retention | null {
  if (!input || typeof input !== "object") return null;
  const r = input as Record<string, unknown>;
  const date = (v: unknown): v is string =>
    typeof v === "string" && Number.isFinite(Date.parse(v));
  const count = (v: unknown): number | null =>
    typeof v === "string" &&
    /^(0|[1-9][0-9]{0,15})$/.test(v) &&
    Number.isSafeInteger(Number(v))
      ? Number(v)
      : null;
  if (
    r.metric !== "ADJACENT_PERIOD_REPEAT_CUSTOMERS" ||
    !date(r.since) ||
    !date(r.boundary) ||
    !date(r.until)
  )
    return null;
  if (
    Date.parse(r.boundary) - Date.parse(r.since) !== 30 * 86400000 ||
    Date.parse(r.until) - Date.parse(r.boundary) !== 30 * 86400000
  )
    return null;
  const cohort = count(r.cohort),
    returned = count(r.returned),
    notReturnedInWindow = count(r.notReturnedInWindow);
  if (
    cohort === null ||
    returned === null ||
    notReturnedInWindow === null ||
    returned > cohort ||
    cohort - returned !== notReturnedInWindow
  )
    return null;
  return {
    since: r.since,
    boundary: r.boundary,
    until: r.until,
    cohort,
    returned,
    notReturnedInWindow,
  };
}
