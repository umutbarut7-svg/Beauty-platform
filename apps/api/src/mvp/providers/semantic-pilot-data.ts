import { ServiceUnavailableException } from "@nestjs/common";
import { createHash } from "node:crypto";
import { SEMANTIC_PILOT_TERMS } from "@beauty-platform/types";

const deny = () =>
  new ServiceUnavailableException("AI_PILOT_DATA_REVIEW_REQUIRED");

// Only controlled public service terms, never arbitrary customer input, may
// be transmitted during the initial tenant-scoped production pilot.
const terms = new Set<string>(SEMANTIC_PILOT_TERMS);

export function assertSemanticPilotTenant(businessId?: string) {
  if (process.env.NODE_ENV !== "production") return;
  if (
    !businessId ||
    process.env.MVP_AI_LIVE_EMBEDDING_PILOT_ENABLED !== "true" ||
    businessId !== process.env.MVP_AI_LIVE_EMBEDDING_PILOT_BUSINESS_ID
  )
    throw deny();
}

export function pilotCatalogDigest(
  businessId: string,
  serviceId: string,
  input: string,
) {
  return createHash("sha256")
    .update(JSON.stringify([businessId, serviceId, input]))
    .digest("hex");
}

export function pilotCatalogRevision(
  businessId: string,
  serviceId: string,
  input: string,
  model: string,
  serviceUpdatedAt: Date,
  businessUpdatedAt: Date,
) {
  return createHash("sha256")
    .update(
      JSON.stringify([
        pilotCatalogDigest(businessId, serviceId, input),
        model,
        serviceUpdatedAt.toISOString(),
        businessUpdatedAt.toISOString(),
      ]),
    )
    .digest("hex");
}

export function reviewedPilotCatalog(
  businessId: string,
  serviceId: string,
  input: string,
) {
  if (process.env.NODE_ENV !== "production") return input;
  assertSemanticPilotTenant(businessId);
  // The operator reviews the exact outbound text. A change to the business
  // name, service name or description invalidates the approval.
  const raw = process.env.MVP_AI_PILOT_REVIEWED_CATALOG_DIGESTS ?? "";
  if (!raw || raw.length > 32768) throw deny();
  const entries = raw.split(",");
  if (
    entries.length > 256 ||
    entries.some((entry) => !/^[a-f0-9]{64}$/.test(entry)) ||
    new Set(entries).size !== entries.length
  )
    throw deny();
  const digest = pilotCatalogDigest(businessId, serviceId, input);
  if (!entries.includes(digest)) throw deny();
  return input;
}

export function reviewedPilotQuery(query: string, businessId?: string) {
  if (process.env.NODE_ENV !== "production") return query;
  assertSemanticPilotTenant(businessId);
  const term = query.normalize("NFC").trim().toLocaleLowerCase("tr-TR");
  if (!terms.has(term)) throw deny();
  // Return the controlled vocabulary entry, not the original input.
  return term;
}
