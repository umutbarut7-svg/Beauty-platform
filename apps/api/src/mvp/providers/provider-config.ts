import { validPhotoPolicy, type VisualArea } from "@beauty-platform/types";
import { ServiceUnavailableException } from "@nestjs/common";

export function configuredInteger(name: string, min: number, max: number) {
  const raw = process.env[name];
  const value = Number(raw);
  if (!raw || !Number.isInteger(value) || value < min || value > max)
    throw new ServiceUnavailableException("PROVIDER_CONFIGURATION_REQUIRED");
  return value;
}
// Non-hair contracts require independent policy and model configuration;
// a previously accepted hair notice is never valid for another area.
export function photoPolicy(area: VisualArea = "HAIR") {
  const prefix = area === "HAIR" ? "MVP_PHOTO_" : "MVP_" + area + "_PHOTO_";
  return reviewedPhotoPolicy(prefix);
}
export function targetComparisonPolicy(area: VisualArea) {
  return reviewedPhotoPolicy("MVP_" + area + "_TARGET_COMPARE_");
}
export function targetPhotoPolicy(area: VisualArea) {
  return reviewedPhotoPolicy("MVP_" + area + "_TARGET_PHOTO_");
}
function reviewedPhotoPolicy(prefix: string) {
  if (process.env[prefix + "POLICY_REVIEWED"] !== "true") return null;
  const version = process.env[prefix + "POLICY_VERSION"];
  const notice = process.env[prefix + "NOTICE"];
  try {
    const policy = {
      version,
      notice,
      retentionHours: configuredInteger(prefix + "RETENTION_HOURS", 1, 720),
    };
    if (!validPhotoPolicy(policy)) return null;
    return {
      ...policy,
      auditDays: configuredInteger(prefix + "AUDIT_RETENTION_DAYS", 1, 3650),
    };
  } catch {
    return null;
  }
}
export function aiConfigured() {
  return (
    process.env.MVP_AI_ENABLED === "true" &&
    Boolean(process.env.OPENAI_API_KEY?.trim())
  );
}
export function visionModel(area: VisualArea = "HAIR") {
  return process.env[
    area === "HAIR" ? "OPENAI_VISION_MODEL" : "OPENAI_" + area + "_VISION_MODEL"
  ]?.trim();
}
export function visionConfigured(area: VisualArea = "HAIR") {
  return (
    aiConfigured() &&
    Boolean(visionModel(area)) &&
    (area === "HAIR" ||
      process.env["MVP_VISUAL_" + area + "_ENABLED"] === "true")
  );
}
export const EMBEDDING_DIMENSIONS = 1536;
export function embeddingModel() {
  const model = process.env.OPENAI_EMBEDDING_MODEL;
  if (
    !aiConfigured() ||
    !["text-embedding-3-small", "text-embedding-3-large"].includes(model ?? "")
  )
    throw new ServiceUnavailableException("EMBEDDING_PROVIDER_UNAVAILABLE");
  return model!;
}
export function assertMvpEnabled() {
  if (process.env.STAGE33_MVP_ENABLED !== "true")
    throw new ServiceUnavailableException("MVP_FEATURE_DISABLED");
}
