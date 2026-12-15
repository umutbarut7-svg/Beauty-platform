import { ServiceUnavailableException } from "@nestjs/common";
import type { AIProviderBudgetService } from "../../monetization/ai-provider-budget.service.js";

export type ProviderCostContext = Parameters<
  AIProviderBudgetService["reserve"]
>[0];
type Budget = Pick<
  AIProviderBudgetService,
  "reserve" | "dispatch" | "settle" | "markUnknown" | "cancelBeforeDispatch"
>;

function quantity(value: unknown): bigint {
  if (typeof value !== "number" || !Number.isSafeInteger(value) || value < 0)
    throw new ServiceUnavailableException("AI_PROVIDER_USAGE_UNVERIFIED");
  return BigInt(value);
}

// No external call before committed admission and dispatch. Never retry a
// transport, or release an uncertain hold. Settle usage before interpreting
// the answer, so rejected/incomplete content still records provider spend.
export async function runCostedProviderCall(
  budget: Budget,
  context: ProviderCostContext,
  transport: () => Promise<Record<string, unknown>>,
  resource: "responses" | "embeddings",
) {
  const hold = await budget.reserve(context);
  // If dispatch throws, the transaction outcome might be unknown; leave the
  // hold intact for reconciliation rather than release it speculatively.
  await budget.dispatch(hold.provider, hold.id);
  let settled = false;
  try {
    const response = await transport();
    const usage = response.usage as Record<string, unknown> | undefined;
    if (!usage || Array.isArray(usage) || response.model !== context.model)
      throw new ServiceUnavailableException("AI_PROVIDER_USAGE_UNVERIFIED");
    const input = quantity(
      resource === "embeddings" ? usage.prompt_tokens : usage.input_tokens,
    );
    const output =
      resource === "embeddings" ? 0n : quantity(usage.output_tokens);
    // Neither a nonempty embedding nor a vision input can be admitted as zero usage.
    if (input === 0n || quantity(usage.total_tokens) !== input + output)
      throw new ServiceUnavailableException("AI_PROVIDER_USAGE_UNVERIFIED");
    await budget.settle(hold.provider, hold.id, input, output);
    // Persist the actual spend first, but never present a result outside the
    // admitted token ceilings. No second provider request follows an overage.
    settled = true;
    if (response.error != null)
      throw new ServiceUnavailableException("AI_PROVIDER_UNAVAILABLE");
    if (input > context.maxInputTokens || output > context.maxOutputTokens)
      throw new ServiceUnavailableException("AI_PROVIDER_USAGE_BOUND_EXCEEDED");
    return response;
  } catch (error) {
    // Settlement may have committed before a response failure. A failed
    // UNKNOWN transition must never erase a valid settlement.
    if (!settled)
      await budget.markUnknown(hold.provider, hold.id).catch(() => undefined);
    throw error;
  }
}
