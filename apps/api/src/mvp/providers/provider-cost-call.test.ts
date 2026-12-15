import { describe, expect, it, vi } from "vitest";
import {
  runCostedProviderCall,
  type ProviderCostContext,
} from "./provider-cost-call.js";
const context: ProviderCostContext = {
  eventId: "event",
  actorId: "owner",
  provider: "OPENAI",
  model: "fixture",
  configurationId: "rate",
  maxInputTokens: 100n,
  maxOutputTokens: 20n,
};
function fixture() {
  const sequence: string[] = [];
  const budget = {
    reserve: vi.fn(async () => {
      sequence.push("reserve");
      return { provider: "OPENAI", id: "hold" };
    }),
    dispatch: vi.fn(async () => {
      sequence.push("dispatch");
    }),
    settle: vi.fn(async () => {
      sequence.push("settle");
    }),
    markUnknown: vi.fn(async () => {
      sequence.push("unknown");
    }),
    cancelBeforeDispatch: vi.fn(async () => {}),
  };
  const transport = vi.fn(async () => {
    sequence.push("transport");
    return {
      model: "fixture",
      usage: { input_tokens: 12, output_tokens: 3, total_tokens: 15 },
      status: "incomplete",
    };
  });
  return { sequence, budget, transport };
}
describe("costed provider boundary", () => {
  it("commits admission before transport and settles even incomplete output", async () => {
    const { budget, transport, sequence } = fixture();
    await expect(
      runCostedProviderCall(budget, context, transport, "responses"),
    ).resolves.toMatchObject({ status: "incomplete" });
    expect(sequence).toEqual(["reserve", "dispatch", "transport", "settle"]);
    expect(budget.settle).toHaveBeenCalledWith("OPENAI", "hold", 12n, 3n);
  });
  it("never calls transport if admission or dispatch fails", async () => {
    const { budget, transport } = fixture();
    budget.reserve.mockRejectedValueOnce(new Error("denied"));
    await expect(
      runCostedProviderCall(budget, context, transport, "responses"),
    ).rejects.toThrow("denied");
    budget.dispatch.mockRejectedValueOnce(new Error("dispatch uncertain"));
    await expect(
      runCostedProviderCall(budget, context, transport, "responses"),
    ).rejects.toThrow("dispatch uncertain");
    expect(transport).not.toHaveBeenCalled();
    expect(budget.cancelBeforeDispatch).not.toHaveBeenCalled();
  });
  it("retains uncertain cost after timeout or untrusted usage", async () => {
    const { budget, transport } = fixture();
    transport.mockRejectedValueOnce(new Error("timeout"));
    await expect(
      runCostedProviderCall(budget, context, transport, "responses"),
    ).rejects.toThrow("timeout");
    await expect(
      runCostedProviderCall(
        budget,
        context,
        async () => ({ model: "other", usage: {} }),
        "responses",
      ),
    ).rejects.toThrow("AI_PROVIDER_USAGE_UNVERIFIED");
    expect(budget.markUnknown).toHaveBeenCalledTimes(2);
    expect(budget.settle).not.toHaveBeenCalled();
    expect(budget.cancelBeforeDispatch).not.toHaveBeenCalled();
  });
  it("settles out-of-bound actual usage before withholding the result", async () => {
    const { budget } = fixture();
    await expect(
      runCostedProviderCall(
        budget,
        context,
        async () => ({
          model: "fixture",
          usage: { input_tokens: 101, output_tokens: 1, total_tokens: 102 },
        }),
        "responses",
      ),
    ).rejects.toThrow("AI_PROVIDER_USAGE_BOUND_EXCEEDED");
    expect(budget.settle).toHaveBeenCalledWith("OPENAI", "hold", 101n, 1n);
    expect(budget.markUnknown).not.toHaveBeenCalled();
    expect(budget.cancelBeforeDispatch).not.toHaveBeenCalled();
  });
  it("settles embedding usage without inventing output tokens", async () => {
    const { budget } = fixture();
    await runCostedProviderCall(
      budget,
      context,
      async () => ({
        model: "fixture",
        usage: { prompt_tokens: 9, total_tokens: 9 },
      }),
      "embeddings",
    );
    expect(budget.settle).toHaveBeenCalledWith("OPENAI", "hold", 9n, 0n);
  });
});

it("keeps an impossible zero-input usage receipt on hold", async () => {
  const { budget } = fixture();
  await expect(
    runCostedProviderCall(
      budget,
      context,
      async () => ({
        model: "fixture",
        usage: { prompt_tokens: 0, total_tokens: 0 },
      }),
      "embeddings",
    ),
  ).rejects.toThrow("AI_PROVIDER_USAGE_UNVERIFIED");
  expect(budget.settle).not.toHaveBeenCalled();
  expect(budget.markUnknown).toHaveBeenCalledOnce();
});
it("accounts for confirmed usage but withholds contradictory success payloads", async () => {
  const { budget } = fixture();
  await expect(
    runCostedProviderCall(
      budget,
      context,
      async () => ({
        model: "fixture",
        error: { message: "private" },
        usage: { prompt_tokens: 8, total_tokens: 8 },
      }),
      "embeddings",
    ),
  ).rejects.toThrow("AI_PROVIDER_UNAVAILABLE");
  expect(budget.settle).toHaveBeenCalledWith("OPENAI", "hold", 8n, 0n);
  expect(budget.markUnknown).not.toHaveBeenCalled();
});
