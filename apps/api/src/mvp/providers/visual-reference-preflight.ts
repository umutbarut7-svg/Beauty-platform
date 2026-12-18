import { createHash } from "node:crypto";
import { constants } from "node:fs";
import { lstat, open, realpath } from "node:fs/promises";
import { isAbsolute, join, relative, sep } from "node:path";
import sharp from "sharp";
import type { VisualArea } from "@beauty-platform/types";
import { reviewReferenceManifest } from "./visual-reference-library.js";

const MAX_DOCUMENT_BYTES = 2 * 1024 * 1024;
const MAX_ASSET_BYTES = 5 * 1024 * 1024;
const evidenceFiles = {
  "license-proof.bin": "licenseEvidenceSha256",
  "permission-proof.bin": "permissionEvidenceSha256",
  "privacy-proof.bin": "privacyEvidenceSha256",
  "expert-review.bin": "expertReviewSha256",
} as const;
type ReviewedEntry = {
  id: string;
  assetSha256: string;
} & Record<(typeof evidenceFiles)[keyof typeof evidenceFiles], string>;
const digest = (bytes: Buffer) =>
  createHash("sha256").update(bytes).digest("hex");
const reject = () => new Error("VISUAL_REFERENCE_PREFLIGHT_REJECTED");

async function privateDir(path: string) {
  const stat = await lstat(path);
  if (!stat.isDirectory() || (stat.mode & 0o077) !== 0) throw reject();
  return realpath(path);
}

// Open bounded, regular, owner-only files. No symlinks, hard links, devices,
// FIFOs or filenames from source URLs. The private workspace must not be
// concurrently writable by other processes during review.
async function readPrivate(path: string, max: number) {
  const file = await open(
    path,
    constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK,
  );
  try {
    const before = await file.stat();
    if (
      !before.isFile() ||
      before.nlink !== 1 ||
      (before.mode & 0o077) !== 0 ||
      before.size < 1 ||
      before.size > max
    )
      throw reject();
    const bytes = Buffer.alloc(before.size + 1);
    let offset = 0;
    while (offset < bytes.length) {
      const { bytesRead } = await file.read(
        bytes,
        offset,
        bytes.length - offset,
      );
      if (!bytesRead) break;
      offset += bytesRead;
    }
    const after = await file.stat();
    if (
      offset !== before.size ||
      after.size !== before.size ||
      after.mtimeMs !== before.mtimeMs ||
      after.ctimeMs !== before.ctimeMs
    )
      throw reject();
    return bytes.subarray(0, offset);
  } finally {
    await file.close();
  }
}

function within(path: string, parent: string) {
  const rel = relative(parent, path);
  return (
    rel === "" ||
    (!isAbsolute(rel) && rel !== ".." && !rel.startsWith(`..${sep}`))
  );
}

function validationExclusions(raw: unknown, area: VisualArea) {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) throw reject();
  const doc = raw as Record<string, unknown>;
  const list = doc.assetSha256;
  if (
    Object.keys(doc).sort().join(",") !== "area,assetSha256,dataset" ||
    doc.dataset !== "VALIDATION" ||
    doc.area !== area ||
    !Array.isArray(list) ||
    !list.length ||
    list.length > 10000 ||
    list.some(
      (value) => typeof value !== "string" || !/^[a-f0-9]{64}$/.test(value),
    ) ||
    new Set(list).size !== list.length
  )
    throw reject();
  return new Set<string>(list);
}

async function checkAsset(bytes: Buffer) {
  const image = sharp(bytes, {
    limitInputPixels: 20_000_000,
    animated: false,
    failOn: "warning",
  });
  const metadata = await image.metadata();
  if (
    !["jpeg", "png"].includes(metadata.format ?? "") ||
    (metadata.pages ?? 1) !== 1 ||
    metadata.exif ||
    metadata.iptc ||
    metadata.xmp ||
    metadata.comments?.length
  )
    throw reject();
  // Actually decode, not just recognize a header. The temporary output is
  // discarded; no generated media, image path, metadata or pixel is emitted.
  await image
    .resize({
      width: 1600,
      height: 1600,
      fit: "inside",
      withoutEnlargement: true,
    })
    .toBuffer();
}

// Offline only. A match proves byte integrity and exact-digest separation,
// not ownership, consent, reviewer identity, de-identification or quality.
// No DB, storage, network, provider call, activation or output files.
export async function preflightVisualReferenceBundle(input: {
  directory: string;
  repository: string;
  area: VisualArea;
}) {
  try {
    const root = await privateDir(input.directory);
    const repo = await realpath(input.repository);
    if (within(root, repo) || within(repo, root)) throw reject();
    const manifest: unknown = JSON.parse(
      (
        await readPrivate(join(root, "manifest.json"), MAX_DOCUMENT_BYTES)
      ).toString("utf8"),
    );
    const reviewed = reviewReferenceManifest(manifest, input.area);
    const { entries } = manifest as { entries: ReviewedEntry[] };
    // Only hashes of an independently held, non-personal holdout set.
    // No reference image belonging to that exact-byte set is admitted here.
    const exclusionBytes = await readPrivate(
      join(root, "validation-exclusions.json"),
      MAX_DOCUMENT_BYTES,
    );
    const exclusions = validationExclusions(
      JSON.parse(exclusionBytes.toString("utf8")),
      input.area,
    );
    for (const entry of entries) {
      if (exclusions.has(entry.assetSha256)) throw reject();
      const dir = await privateDir(join(root, entry.id));
      if (dir !== join(root, entry.id)) throw reject();
      const asset = await readPrivate(join(dir, "asset.bin"), MAX_ASSET_BYTES);
      if (digest(asset) !== entry.assetSha256) throw reject();
      await checkAsset(asset);
      for (const [filename, field] of Object.entries(evidenceFiles)) {
        const evidence = await readPrivate(
          join(dir, filename),
          MAX_DOCUMENT_BYTES,
        );
        if (digest(evidence) !== entry[field]) throw reject();
      }
    }
    return {
      status: "BYTE_INTEGRITY_CHECKED" as const,
      area: reviewed.area,
      revision: reviewed.revision,
      referenceCount: entries.length,
      validationIndexSha256: digest(exclusionBytes),
      exactHoldoutDigestOverlap: false,
      humanReviewVerified: false,
      independentQualityValidated: false,
      releaseApproved: false,
      providerValidated: false,
    };
  } catch {
    // Filesystem/decoder/JSON errors may contain paths, content or identifiers.
    // Never emit them or individual references in console or CI logs.
    throw reject();
  }
}
