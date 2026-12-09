export type RequestIdentity = Readonly<{
  businessId: string;
  marketId: string;
  subjectId: string;
  type: string;
  requestedBy: string;
  idempotencyKey: string;
}>;
export type TransitionIdentity = Readonly<{
  businessId: string;
  requestId: string;
  toState: string;
  reason: string;
  actorId: string;
  idempotencyKey: string;
}>;
export type SubjectBinding = Readonly<{
  businessId: string;
  marketId: string;
  subjectId: string;
}>;
const valid = (x: unknown): x is string =>
  typeof x === "string" && x.length > 0 && x.trim() === x;
export function subjectMatches(
  expected: SubjectBinding,
  resolved: SubjectBinding | null,
): boolean {
  return (
    resolved !== null &&
    valid(expected.businessId) &&
    valid(expected.marketId) &&
    valid(expected.subjectId) &&
    expected.businessId === resolved.businessId &&
    expected.marketId === resolved.marketId &&
    expected.subjectId === resolved.subjectId
  );
}
export function requestReplayMatches(
  a: RequestIdentity,
  b: RequestIdentity,
): boolean {
  const keys = [
    "businessId",
    "marketId",
    "subjectId",
    "type",
    "requestedBy",
    "idempotencyKey",
  ] as const;
  return keys.every((k) => valid(a[k]) && a[k] === b[k]);
}
export function transitionReplayMatches(
  a: TransitionIdentity,
  b: TransitionIdentity,
): boolean {
  const keys = [
    "businessId",
    "requestId",
    "toState",
    "reason",
    "actorId",
    "idempotencyKey",
  ] as const;
  return keys.every((k) => valid(a[k]) && a[k] === b[k]);
}
