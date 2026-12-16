import { ServiceUnavailableException } from "@nestjs/common";

// Capture the requested model before transport. Do not infer attribution from
// configuration after receiving a response or combine separate model messages.
export function visualResponse(input: unknown, requested: string) {
  const row = input as Record<string, unknown> | null;
  if (
    !row ||
    row.status !== "completed" ||
    row.error != null ||
    row.incomplete_details != null
  )
    throw new ServiceUnavailableException("VISUAL_ANALYSIS_INCOMPLETE");
  if (!requested.trim() || row.model !== requested)
    throw new ServiceUnavailableException("VISUAL_MODEL_UNVERIFIED");
  if (
    !Array.isArray(row.output) ||
    row.output.some(
      (part) => !part || !["message", "reasoning"].includes(part.type),
    )
  )
    throw new ServiceUnavailableException("VISUAL_OUTPUT_INVALID");
  const messages = row.output.filter((item) => item.type === "message");
  const message = messages[0];
  if (
    messages.length !== 1 ||
    (message.role !== undefined && message.role !== "assistant") ||
    (message.status !== undefined && message.status !== "completed") ||
    !Array.isArray(message.content) ||
    message.content.length !== 1
  )
    throw new ServiceUnavailableException("VISUAL_ANALYSIS_UNAVAILABLE");
  const part = message.content[0];
  if (
    part?.type !== "output_text" ||
    typeof part.text !== "string" ||
    part.text.length > 12000
  )
    throw new ServiceUnavailableException("VISUAL_OUTPUT_INVALID");
  try {
    return { model: row.model, plan: JSON.parse(part.text) as unknown };
  } catch {
    throw new ServiceUnavailableException("VISUAL_OUTPUT_INVALID");
  }
}
