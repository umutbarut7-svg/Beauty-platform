export type ConsentScope = {
  businessId: string;
  marketId: string;
  subjectId: string;
  purpose: string;
  noticeVersion: string;
};
export type ConsentRecord = ConsentScope & {
  status: string;
  createdAt: Date;
  grantedAt: Date | null;
  withdrawnAt: Date | null;
};
// Input must be the authoritative latest record for the exact scope, read server-side.
export function permitsConsent(
  scope: ConsentScope,
  latest: ConsentRecord | null,
  now: Date,
): boolean {
  if (!latest || !Number.isFinite(now.getTime())) return false;
  const keys: (keyof ConsentScope)[] = [
    "businessId",
    "marketId",
    "subjectId",
    "purpose",
    "noticeVersion",
  ];
  if (
    keys.some(
      (k) =>
        typeof scope[k] !== "string" ||
        !scope[k].trim() ||
        scope[k] !== latest[k],
    )
  )
    return false;
  const created = latest.createdAt.getTime();
  const granted = latest.grantedAt?.getTime();
  return (
    latest.status === "GRANTED" &&
    latest.withdrawnAt === null &&
    Number.isFinite(created) &&
    created <= now.getTime() &&
    granted !== undefined &&
    Number.isFinite(granted) &&
    granted <= now.getTime()
  );
}
