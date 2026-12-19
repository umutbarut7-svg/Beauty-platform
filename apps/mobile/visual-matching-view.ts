import type {
  SemanticMatches,
  VisualMatchingStatus,
} from "@beauty-platform/types";

const invalid = () => new Error("Kayıtlı hizmet eşleştirmesi doğrulanamadı.");
function record(raw: unknown): Record<string, unknown> {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) throw invalid();
  return raw as Record<string, unknown>;
}
function id(raw: unknown) {
  if (typeof raw !== "string" || !/^[A-Za-z0-9_-]{1,64}$/.test(raw))
    throw invalid();
  return raw;
}
function title(raw: unknown) {
  if (
    typeof raw !== "string" ||
    !raw.trim() ||
    raw.length > 500 ||
    Array.from(raw).some((character) => {
      const code = character.charCodeAt(0);
      return code < 32 || code === 127;
    })
  )
    throw invalid();
  return raw;
}

// Only actual, bounded, uniquely identified catalogue rows may become booking actions.
// Similarity is a provider metric, not a customer-facing health or beauty score.
export function readVisualMatches(raw: unknown): SemanticMatches {
  const row = record(raw);
  if (
    row.provider !== "OPENAI_PGVECTOR" ||
    (row.status !== "MATCHED" && row.status !== "NO_MATCH") ||
    (row.reason !== undefined &&
      (row.reason !== "CONSULTATION_UNCLEAR" || row.status !== "NO_MATCH")) ||
    !Array.isArray(row.items) ||
    row.items.length > 20 ||
    (row.status === "MATCHED" ? !row.items.length : !!row.items.length)
  )
    throw invalid();
  const seen = new Set<string>();
  const items = row.items.map((rawItem: unknown) => {
    const item = record(rawItem);
    const businessId = id(item.businessId),
      serviceId = id(item.serviceId);
    const key = businessId + ":" + serviceId;
    if (
      seen.has(key) ||
      typeof item.similarity !== "number" ||
      !Number.isFinite(item.similarity) ||
      item.similarity < -1.000001 ||
      item.similarity > 1.000001
    )
      throw invalid();
    seen.add(key);
    return {
      businessId,
      serviceId,
      businessName: title(item.businessName),
      serviceName: title(item.serviceName),
      similarity: item.similarity,
    };
  });
  return {
    provider: "OPENAI_PGVECTOR",
    status: row.status,
    ...(row.reason === "CONSULTATION_UNCLEAR" ? { reason: row.reason } : {}),
    items,
  };
}

export function readVisualMatchingStatus(raw: unknown): VisualMatchingStatus {
  const row = record(raw);
  const status = row.status;
  if (
    status !== "NOT_REQUESTED" &&
    status !== "RUNNING" &&
    status !== "READY" &&
    status !== "FAILED"
  )
    throw invalid();
  const result = row.result === null ? null : readVisualMatches(row.result);
  if (
    (status === "READY" && !result) ||
    ((status === "NOT_REQUESTED" || status === "RUNNING") && result)
  )
    throw invalid();
  const revision = row.refreshRevision;
  if (
    revision !== undefined &&
    (typeof revision !== "string" ||
      !/^[a-f0-9]{64}$/.test(revision) ||
      (status !== "READY" && status !== "FAILED") ||
      result?.status !== "NO_MATCH" ||
      result.reason === "CONSULTATION_UNCLEAR")
  )
    throw invalid();
  return {
    status,
    result,
    ...(typeof revision === "string" ? { refreshRevision: revision } : {}),
  };
}
