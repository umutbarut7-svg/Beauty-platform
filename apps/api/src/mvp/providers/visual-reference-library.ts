import { createHash } from "node:crypto";
import { ServiceUnavailableException } from "@nestjs/common";
import type { VisualArea } from "@beauty-platform/types";
import type { PrismaService } from "../../database/prisma.service.js";

const tagSets = {
  HAIR: [
    "straight texture",
    "wavy texture",
    "curly texture",
    "coily texture",
    "visible colour tone",
    "cosmetic colour history",
    "visible strand appearance",
    "professional cosmetic product category",
  ],
  SKIN: [
    "diverse visible skin tones",
    "cosmetic texture appearance",
    "cosmetic hydration context",
    "cosmetic care product category",
  ],
  NAIL: [
    "visible nail shape",
    "polish appearance",
    "cosmetic nail care",
    "cosmetic nail product category",
  ],
} as const;
type RecordValue = Record<string, unknown>;
const deny = () =>
  new ServiceUnavailableException("VISUAL_REFERENCE_REVIEW_REQUIRED");
const hash = (v: unknown): v is string =>
  typeof v === "string" && /^[a-f0-9]{64}$/.test(v);
const opaque = (v: unknown): v is string =>
  typeof v === "string" && /^[a-zA-Z0-9_-]{1,64}$/.test(v);
function object(v: unknown, keys: string[]): RecordValue {
  if (
    !v ||
    typeof v !== "object" ||
    Array.isArray(v) ||
    Object.keys(v).sort().join(",") !== [...keys].sort().join(",")
  )
    throw deny();
  return v as RecordValue;
}
function sortedJson(value: unknown): string {
  if (Array.isArray(value)) return "[" + value.map(sortedJson).join(",") + "]";
  if (value && typeof value === "object") {
    const record = value as RecordValue;
    return (
      "{" +
      Object.keys(record)
        .sort()
        .map((key) => JSON.stringify(key) + ":" + sortedJson(record[key]))
        .join(",") +
      "}"
    );
  }
  return JSON.stringify(value);
}
function secureSource(v: unknown): boolean {
  if (typeof v !== "string" || v.length > 500) return false;
  try {
    const u = new URL(v);
    return (
      u.protocol === "https:" &&
      !!u.hostname &&
      !u.username &&
      !u.password &&
      !u.search &&
      !u.hash &&
      !u.port
    );
  } catch {
    return false;
  }
}
function tagsFor(area: VisualArea) {
  return new Set<string>(tagSets[area]);
}
const admitted = new WeakSet<object>();
export type ReviewedVisualReference = Readonly<{
  area: VisualArea;
  revision: string;
  tags: readonly string[];
}>;

// Only the exact reviewed, non-identifying taxonomy is passed to analysis.
// Source links, consent/rights proofs, assets, reviewer identities and any
// independent evaluation dataset are NEVER transmitted to the provider.
export function reviewReferenceManifest(
  raw: unknown,
  area: VisualArea,
): ReviewedVisualReference {
  const doc = object(raw, ["dataset", "area", "version", "entries"]);
  if (
    doc.dataset !== "REFERENCE" ||
    doc.area !== area ||
    !opaque(doc.version) ||
    !Array.isArray(doc.entries) ||
    !doc.entries.length ||
    doc.entries.length > 32
  )
    throw deny();
  const validTags = tagsFor(area);
  const tags = new Set<string>();
  const ids = new Set<string>();
  const assetDigests = new Set<string>();
  for (const item of doc.entries as unknown[]) {
    const e = object(item, [
      "id",
      "assetSha256",
      "sourceKind",
      "sourceLocator",
      "license",
      "licenseEvidenceSha256",
      "permissionEvidenceSha256",
      "privacyEvidenceSha256",
      "expertReviewSha256",
      "expertRef",
      "purpose",
      "permission",
      "tags",
    ]);
    if (
      !opaque(e.id) ||
      ids.has(e.id) ||
      !hash(e.assetSha256) ||
      assetDigests.has(e.assetSha256) ||
      (e.sourceKind !== "LICENSED_WEB" && e.sourceKind !== "CONSENTED_PILOT") ||
      (e.sourceKind === "LICENSED_WEB"
        ? !secureSource(e.sourceLocator)
        : !opaque(e.sourceLocator)) ||
      typeof e.license !== "string" ||
      !/^[a-zA-Z0-9_. -]{1,80}$/.test(e.license) ||
      !hash(e.licenseEvidenceSha256) ||
      !hash(e.permissionEvidenceSha256) ||
      !hash(e.privacyEvidenceSha256) ||
      !hash(e.expertReviewSha256) ||
      !opaque(e.expertRef) ||
      e.purpose !== "COSMETIC_CONTEXT" ||
      e.permission !== "NONIDENTIFYING_LABELS_REVIEWED" ||
      !Array.isArray(e.tags) ||
      !e.tags.length ||
      e.tags.length > 4 ||
      new Set(e.tags).size !== e.tags.length ||
      e.tags.some((tag) => typeof tag !== "string" || !validTags.has(tag))
    )
      throw deny();
    ids.add(e.id);
    assetDigests.add(e.assetSha256);
    for (const tag of e.tags as string[]) tags.add(tag);
  }
  return Object.freeze({
    area,
    revision: createHash("sha256").update(sortedJson(doc)).digest("hex"),
    tags: Object.freeze([...tags].sort()),
  });
}
function configuredDigest(area: VisualArea) {
  return process.env["MVP_VISUAL_" + area + "_REFERENCE_DIGEST"];
}
export async function loadVisualReference(
  db: Pick<PrismaService, "mvpVisualReferenceRelease">,
  area: VisualArea,
  now = new Date(),
) {
  const digest = configuredDigest(area);
  // No implicit release selection, no corpus and no new provider capability.
  if (digest === undefined || digest === "") return undefined;
  if (!hash(digest)) throw deny();
  const release = await db.mvpVisualReferenceRelease.findFirst({
    where: {
      digest,
      area,
      approvedAt: { lte: now },
      expiresAt: { gt: now },
      revokedAt: null,
    },
    select: { manifest: true },
  });
  if (!release) throw deny();
  const reviewed = reviewReferenceManifest(release.manifest, area);
  if (reviewed.revision !== digest) throw deny();
  admitted.add(reviewed);
  return reviewed;
}
export function referenceForDispatch(
  area: VisualArea,
  context?: ReviewedVisualReference,
) {
  if (!context) {
    if (configuredDigest(area)) throw deny();
    return undefined;
  }
  if (
    !admitted.has(context) ||
    context.area !== area ||
    !hash(context.revision) ||
    context.revision !== configuredDigest(area) ||
    !context.tags.length ||
    new Set(context.tags).size !== context.tags.length ||
    context.tags.some((tag) => !tagsFor(area).has(tag))
  )
    throw deny();
  return context.tags;
}
