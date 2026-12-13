import type { AISafetyEngine } from "./ai-safety.service.js";

// The tool has already returned. Output screening must not imply rollback.
export function projectConfirmedResult(
  safety: Pick<AISafetyEngine, "evaluate">,
  raw: unknown,
): { result: unknown; withheld: boolean } {
  try {
    const decision = safety.evaluate(raw);
    if (decision.allowed) {
      return { result: decision.sanitized, withheld: false };
    }
  } catch {
    // Serialization or screening failure is also fail-closed for disclosure.
  }
  return { result: { status: "DETAILS_WITHHELD" }, withheld: true };
}
