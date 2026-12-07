export function allocatedCreditBalance(
  grants: ReadonlyArray<{
    id: string;
    currency: string;
    amountMinor: bigint;
    expiresAt: Date | null;
    consumptions: ReadonlyArray<{ id: string; amountMinor: bigint }>;
  }>,
  currency: string,
  now: Date,
): bigint {
  if (!Number.isFinite(now.getTime())) throw new Error("Invalid balance date");
  const seen = new Set<string>();
  const consumedIds = new Set<string>();
  let balance = 0n;
  for (const grant of grants) {
    if (grant.currency !== currency) continue;
    if (!grant.id || seen.has(grant.id) || grant.amountMinor < 0n ||
        (grant.expiresAt && !Number.isFinite(grant.expiresAt.getTime())))
      throw new Error("Invalid credit grant");
    seen.add(grant.id);
    let consumed = 0n;
    for (const entry of grant.consumptions) {
      if (!entry.id || consumedIds.has(entry.id) || entry.amountMinor < 0n)
        throw new Error("Invalid credit consumption");
      consumedIds.add(entry.id);
      consumed += entry.amountMinor;
    }
    if (consumed > grant.amountMinor) throw new Error("Credit grant over-consumed");
    if (!grant.expiresAt || grant.expiresAt > now)
      balance += grant.amountMinor - consumed;
  }
  return balance;
}
