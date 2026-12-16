import type { VisualArea } from "@beauty-platform/types";
import { ServiceUnavailableException } from "@nestjs/common";
import { createHash, randomUUID } from "node:crypto";
import { configuredInteger } from "./provider-config.js";
import type { ProviderCostContext } from "./provider-cost-call.js";
export type ProviderActor = {
  actorId: string;
  businessId?: string;
  event?: { kind: "catalog" | "visual"; id: string };
};
const validId = (v: string) => /^[A-Za-z0-9_-]{1,128}$/.test(v);
// Internal identities only. Explicit pricing configuration and admission ceilings
// are operator-controlled, not derived from client text or claimed token usage.
// The configured vision ceiling is not a verified provider token bound: live
// transport remains disabled until that contract is independently accepted.
export function providerCostContext(
  resource: "embeddings" | "responses",
  model: string,
  actor: ProviderActor,
  area: VisualArea = "HAIR",
): ProviderCostContext {
  const deny = () =>
    new ServiceUnavailableException("AI_COST_ADMISSION_REQUIRED");
  if (
    !validId(actor.actorId) ||
    (actor.businessId !== undefined && !validId(actor.businessId)) ||
    !model.trim() ||
    model.length > 128 ||
    (actor.event !== undefined &&
      (!validId(actor.event.id) ||
        (actor.event.kind !== "catalog" && actor.event.kind !== "visual"))) ||
    (actor.event?.kind === "catalog" &&
      (resource !== "embeddings" || !actor.businessId)) ||
    (actor.event?.kind === "visual" &&
      (resource !== "responses" || actor.businessId !== undefined))
  )
    throw deny();
  const key =
    resource === "embeddings"
      ? "EMBEDDING"
      : area === "HAIR"
        ? "VISION"
        : area + "_VISION";
  const scope = actor.businessId ? "TENANT" : "PUBLIC";
  const configurationId =
    process.env["MVP_AI_" + scope + "_" + key + "_COST_CONFIGURATION_ID"];
  if (!configurationId || !validId(configurationId)) throw deny();
  const maxInputTokens = BigInt(
    configuredInteger(
      "MVP_AI_" + key + "_MAX_INPUT_TOKENS",
      1,
      resource === "embeddings" ? 8192 : 1000000,
    ),
  );
  const eventId = actor.event
    ? "mvp-" +
      createHash("sha256")
        .update(
          JSON.stringify([
            actor.event.kind,
            actor.event.id,
            actor.businessId ?? null,
            actor.actorId,
            ...(resource === "responses" && area !== "HAIR" ? [area] : []),
          ]),
        )
        .digest("hex")
    : "mvp-" + randomUUID();
  return {
    eventId,
    actorId: actor.actorId,
    ...(actor.businessId ? { businessId: actor.businessId } : {}),
    configurationId,
    provider: "OPENAI",
    model,
    maxInputTokens,
    maxOutputTokens: resource === "responses" ? 2000n : 0n,
  };
}
