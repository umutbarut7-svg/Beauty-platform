export interface CreditGrantLedgerInput {
  id: string;
  currency: string;
  amountMinor: bigint;
  createdAt: Date;
  expiresAt: Date | null;
  consumptions: ReadonlyArray<{
    id: string;
    grantId: string;
    amountMinor: bigint;
    createdAt: Date;
  }>;
}

// Arithmetic only. The caller must supply one authorized tenant and owner
// scope, and separately enforce reward revocation and spending eligibility.
// The unexpired remainder is not an authorization to spend.
export function calculateGrantCreditBalance(
  grants: ReadonlyArray<CreditGrantLedgerInput>,
  currency: string,
  asOf: Date,
) {
  if (!/^[A-Z]{3}$/.test(currency) || !Number.isFinite(asOf.getTime()))
    throw new RangeError("Invalid credit balance scope");
  const seenGrants = new Set();
  const seenConsumptions = new Set();
  let unexpiredUnconsumedMinor = 0n;
  let expiredUnconsumedMinor = 0n;
  let consumedMinor = 0n;
  let overConsumedMinor = 0n;
  for (const grant of grants) {
    if (
      !grant.id ||
      seenGrants.has(grant.id) ||
      grant.currency !== currency ||
      typeof grant.amountMinor !== "bigint" ||
      grant.amountMinor <= 0n ||
      !Number.isFinite(grant.createdAt.getTime()) ||
      (grant.expiresAt !== null &&
        (!Number.isFinite(grant.expiresAt.getTime()) ||
          grant.expiresAt <= grant.createdAt))
    )
      throw new RangeError("Invalid credit grant");
    seenGrants.add(grant.id);
    let used = 0n;
    for (const consumption of grant.consumptions) {
      if (
        !consumption.id ||
        seenConsumptions.has(consumption.id) ||
        consumption.grantId !== grant.id ||
        typeof consumption.amountMinor !== "bigint" ||
        consumption.amountMinor <= 0n ||
        !Number.isFinite(consumption.createdAt.getTime()) ||
        consumption.createdAt < grant.createdAt ||
        (grant.expiresAt !== null &&
          consumption.createdAt >= grant.expiresAt)
      )
        throw new RangeError("Invalid credit consumption");
      seenConsumptions.add(consumption.id);
      if (consumption.createdAt <= asOf) used += consumption.amountMinor;
    }
    if (grant.createdAt > asOf) continue;
    consumedMinor += used;
    if (used > grant.amountMinor) {
      overConsumedMinor += used - grant.amountMinor;
      continue;
    }
    const remaining = grant.amountMinor - used;
    if (grant.expiresAt !== null && grant.expiresAt <= asOf)
      expiredUnconsumedMinor += remaining;
    else unexpiredUnconsumedMinor += remaining;
  }
  return {
    currency,
    unexpiredUnconsumedMinor,
    expiredUnconsumedMinor,
    consumedMinor,
    overConsumedMinor,
    status: overConsumedMinor > 0n ? "REVIEW_REQUIRED" : "CALCULATED",
  };
}
