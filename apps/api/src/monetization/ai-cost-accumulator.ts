const SCALE = 1_000_000n;

/** Pure calculation; caller must persist remainder atomically with usage receipt. */
export function accumulateAiCost(
  inputTokens: bigint,
  outputTokens: bigint,
  toolExecutions: bigint,
  rates: {
    inputPerMillionMinor: bigint;
    outputPerMillionMinor: bigint;
    toolExecutionMinor: bigint;
  },
  previousRemainder: bigint,
) {
  if (
    previousRemainder < 0n ||
    previousRemainder >= SCALE ||
    [
      inputTokens,
      outputTokens,
      toolExecutions,
      rates.inputPerMillionMinor,
      rates.outputPerMillionMinor,
      rates.toolExecutionMinor,
    ].some((value) => value < 0n)
  ) {
    throw new Error("Invalid AI cost input");
  }
  const total =
    previousRemainder +
    inputTokens * rates.inputPerMillionMinor +
    outputTokens * rates.outputPerMillionMinor +
    toolExecutions * rates.toolExecutionMinor * SCALE;
  return { amountMinor: total / SCALE, remainder: total % SCALE };
}
