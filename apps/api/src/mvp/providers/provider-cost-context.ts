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
// A single ceiling is used for admission and the actual Responses request.
export const VISION_MAX_OUTPUT_TOKENS = 2000;

export function providerCostLimits(
  resource: "embeddings" | "responses",
  area: VisualArea,
  scope: "TENANT" | "PUBLIC",
) {
  const key =
    resource === "embeddings"
      ? "EMBEDDING"
      : area === "HAIR"
        ? "VISION"
        : area + "_VISION";
  const configurationId =
    process.env["MVP_AI_" + scope + "_" + key + "_COST_CONFIGURATION_ID"];
  if (!configurationId || !validId(configurationId))
    throw new ServiceUnavailableException("AI_COST_ADMISSION_REQUIRED");
  const maxInputTokens = BigInt(
    configuredInteger(
      "MVP_AI_" + key + "_MAX_INPUT_TOKENS",
      1,
      resource === "embeddings" ? 8192 : 1000000,
    ),
  );
  return {
    configurationId,
    maxInputTokens,
    maxOutputTokens:
      resource === "responses" ? BigInt(VISION_MAX_OUTPUT_TOKENS) : 0n,
  };
}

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
  const limits = providerCostLimits(
    resource,
    area,
    actor.businessId ? "TENANT" : "PUBLIC",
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
    ...limits,
    provider: "OPENAI",
    model,
  };
}

// A two-image target comparison must not borrow a one-image reservation or
// event identity. This is a separate fixture admission contract; production
// enablement requires independent usage and pricing acceptance.
export function desiredLookCostContext(
  model: string,
  actor: ProviderActor,
  area: VisualArea,
): ProviderCostContext {
  const deny = () =>
    new ServiceUnavailableException("AI_COST_ADMISSION_REQUIRED");
  if (
    !validId(actor.actorId) ||
    actor.businessId !== undefined ||
    actor.event?.kind !== "visual" ||
    !validId(actor.event.id) ||
    !model.trim() ||
    model.length > 128 ||
    !["HAIR", "SKIN", "NAIL"].includes(area)
  )
    throw deny();
  const key = area + "_TARGET_COMPARISON";
  const configurationId =
    process.env["MVP_AI_PUBLIC_" + key + "_COST_CONFIGURATION_ID"];
  const single = area === "HAIR" ? "VISION" : area + "_VISION";
  if (
    !configurationId ||
    !validId(configurationId) ||
    configurationId ===
      process.env["MVP_AI_PUBLIC_" + single + "_COST_CONFIGURATION_ID"]
  )
    throw deny();
  return {
    provider: "OPENAI",
    model,
    configurationId,
    actorId: actor.actorId,
    eventId:
      "mvp-" +
      createHash("sha256")
        .update(
          JSON.stringify([
            "target-comparison",
            area,
            actor.actorId,
            actor.event.id,
          ]),
        )
        .digest("hex"),
    maxInputTokens: BigInt(
      configuredInteger("MVP_AI_" + key + "_MAX_INPUT_TOKENS", 1, 1000000),
    ),
    maxOutputTokens: BigInt(VISION_MAX_OUTPUT_TOKENS),
  };
}
