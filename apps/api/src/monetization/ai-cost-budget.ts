export interface AICostBudgetSnapshot {
  currency: string;
  limitMicroMinor: bigint;
  settledMicroMinor: bigint;
  reservedMicroMinor: bigint;
}

export interface AICostBudgetRequest {
  currency: string;
  estimatedMicroMinor: bigint;
}

// All values are millionths of a currency minor unit. Never mix this
// scale with legacy estimatedCostMicros without an explicit conversion.
// The caller must obtain and persist the snapshot under a shared budget lock.
export function evaluateAICostBudget(
  snapshot: AICostBudgetSnapshot,
  request: AICostBudgetRequest,
) {
  const amounts = [
    snapshot.limitMicroMinor,
    snapshot.settledMicroMinor,
    snapshot.reservedMicroMinor,
    request.estimatedMicroMinor,
  ];
  if (
    !/^[A-Z]{3}$/.test(snapshot.currency) ||
    snapshot.currency !== request.currency ||
    amounts.some((value) => typeof value !== "bigint" || value < 0n)
  )
    throw new RangeError("Invalid AI cost budget scope or amount");
  const committed =
    snapshot.settledMicroMinor + snapshot.reservedMicroMinor;
  const projected = committed + request.estimatedMicroMinor;
  const remaining =
    snapshot.limitMicroMinor > committed
      ? snapshot.limitMicroMinor - committed
      : 0n;
  const allowed =
    snapshot.limitMicroMinor > 0n &&
    committed < snapshot.limitMicroMinor &&
    projected <= snapshot.limitMicroMinor;
  return {
    currency: snapshot.currency,
    allowed,
    remainingMicroMinor: remaining,
    projectedMicroMinor: projected,
    overLimitMicroMinor:
      projected > snapshot.limitMicroMinor
        ? projected - snapshot.limitMicroMinor
        : 0n,
  };
}
