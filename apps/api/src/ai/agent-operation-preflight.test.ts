import { describe, expect, it } from "vitest";
import {
  assertAgentOperation,
  type AgentOperation,
} from "./agent-operation-preflight.js";
import type { AgentStatus } from "./agent.types.js";

const states: AgentStatus[] = [
  "ACTIVE",
  "NEEDS_INFORMATION",
  "NEEDS_CONFIRMATION",
  "EXECUTING",
  "COMPLETED",
  "FAILED",
  "CANCELLED",
  "NO_MATCH",
];
const operations: AgentOperation[] = ["MESSAGE", "CONFIRM", "REJECT"];

describe("agent operation preflight", () => {
  it.each(states)("permits only valid operations in %s", (state) => {
    const allowed: AgentOperation[] =
      state === "ACTIVE" || state === "NEEDS_INFORMATION"
        ? ["MESSAGE"]
        : state === "NEEDS_CONFIRMATION"
          ? ["CONFIRM", "REJECT"]
          : [];
    for (const operation of operations) {
      const check = () => assertAgentOperation(state, operation);
      if (allowed.includes(operation)) expect(check).not.toThrow();
      else expect(check).toThrow("Agent operation not allowed");
    }
  });

  it("rejects an unrecognized session state", () => {
    expect(() =>
      assertAgentOperation("UNKNOWN" as AgentStatus, "MESSAGE"),
    ).toThrow("Agent operation not allowed");
  });
});
