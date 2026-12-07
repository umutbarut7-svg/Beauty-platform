import type { GovernanceDecision } from "./governance.types.js";

const rank: Readonly<Record<GovernanceDecision, number>> = {
  ALLOW: 0,
  REVIEW: 1,
  BLOCK: 2,
};

export function applyPolicyFloor(
  local: GovernanceDecision,
  mandatory: readonly GovernanceDecision[],
  highRisk: boolean,
): GovernanceDecision {
  const decisions: readonly GovernanceDecision[] = [
    local,
    ...mandatory,
    ...(highRisk ? ["REVIEW" as const] : []),
  ];
  let result: GovernanceDecision = "ALLOW";
  for (const decision of decisions) {
    if (!Object.prototype.hasOwnProperty.call(rank, decision)) return "BLOCK";
    if (rank[decision] > rank[result]) result = decision;
  }
  return result;
}
