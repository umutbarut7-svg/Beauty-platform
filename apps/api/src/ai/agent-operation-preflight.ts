import { ConflictException } from "@nestjs/common";
import type { AgentStatus } from "./agent.types.js";

export type AgentOperation = "MESSAGE" | "CONFIRM" | "REJECT";

// A preflight guard, not a concurrency lock. The persistence layer must
// still compare-and-set the session state and claim the exact action.
export function assertAgentOperation(
  status: AgentStatus,
  operation: AgentOperation,
) {
  const allowed =
    operation === "MESSAGE"
      ? status === "ACTIVE" || status === "NEEDS_INFORMATION"
      : (operation === "CONFIRM" || operation === "REJECT") &&
        status === "NEEDS_CONFIRMATION";
  if (!allowed)
    throw new ConflictException("Agent operation not allowed in current state");
}
