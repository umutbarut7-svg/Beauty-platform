import { createHash } from "node:crypto";
import { constants } from "node:fs";
import { lstat, open, realpath, unlink } from "node:fs/promises";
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

function hashList(value: unknown): string[] {
  if (
    !Array.isArray(value) ||
    !value.length ||
    value.length > 10000 ||
    value.some((v) => typeof v !== "string" || !/^[a-f0-9]{64}$/.test(v)) ||
    new Set(value).size !== value.length
  )
    throw reject();
  return value;
}
function validationExclusions(raw: unknown, area: VisualArea) {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) throw reject();
  const doc = raw as Record<string, unknown>;
  const keys = Object.keys(doc).sort().join(",");
  const hasPixels = keys === "area,assetSha256,dataset,decodedPixelSha256";
  if (
    (!hasPixels && keys !== "area,assetSha256,dataset") ||
    doc.dataset !== "VALIDATION" ||
    doc.area !== area
  )
    throw reject();
  const bytes = hashList(doc.assetSha256);
  const pixels = hasPixels ? hashList(doc.decodedPixelSha256) : undefined;
  if (pixels && pixels.length !== bytes.length) throw reject();
  return {
    bytes: new Set(bytes),
    pixels: pixels ? new Set(pixels) : undefined,
  };
}

async function decodedPixelDigest(bytes: Buffer) {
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
  // Do not hash the compressed representation twice. Canonical sRGB/RGBA
  // pixels and exact dimensions catch lossless re-encoding and stripped metadata.
  // This is exact decoded equality, not perceptual similarity or face matching.
  const { data, info } = await image
    .toColourspace("srgb")
    .ensureAlpha()
    .raw()
    .toBuffer({ resolveWithObject: true });
  if (
    info.channels !== 4 ||
    !info.width ||
    !info.height ||
    info.width * info.height > 20_000_000 ||
    data.length !== info.width * info.height * info.channels
  )
    throw reject();
  return createHash("sha256")
    .update(JSON.stringify(["sRGB-RGBA-v1", info.width, info.height]))
    .update(data)
    .digest("hex");
}

// Build only a digest index from the independently held, non-personal set.
// The independent reviewer must verify rights and privacy before running.
// No asset or evidence bytes are copied to the reference workspace.
export async function buildVisualValidationIndex(input: {
  directory: string;
  referenceDirectory: string;
  repository: string;
  area: VisualArea;
}) {
  try {
    if (!["HAIR", "SKIN", "NAIL"].includes(input.area)) throw reject();
    const root = await privateDir(input.directory);
    const target = await privateDir(input.referenceDirectory);
    const repo = await realpath(input.repository);
    if (
      within(root, repo) ||
      within(repo, root) ||
      within(target, repo) ||
      within(repo, target) ||
      within(root, target) ||
      within(target, root)
    )
      throw reject();
    const manifest: unknown = JSON.parse(
      (
        await readPrivate(
          join(root, "validation-manifest.json"),
          MAX_DOCUMENT_BYTES,
        )
      ).toString("utf8"),
    );
    if (!manifest || typeof manifest !== "object" || Array.isArray(manifest))
      throw reject();
    const doc = manifest as Record<string, unknown>;
    if (
      Object.keys(doc).sort().join(",") !== "area,dataset,entries" ||
      doc.dataset !== "VALIDATION" ||
      doc.area !== input.area ||
      !Array.isArray(doc.entries) ||
      !doc.entries.length ||
      doc.entries.length > 10000
    )
      throw reject();
    const ids = new Set<string>(),
      bytes = new Set<string>(),
      pixels = new Set<string>();
    for (const item of doc.entries as unknown[]) {
      if (!item || typeof item !== "object" || Array.isArray(item))
        throw reject();
      const entry = item as Record<string, unknown>;
      if (
        Object.keys(entry).sort().join(",") !== "assetSha256,id" ||
        typeof entry.id !== "string" ||
        !/^[a-zA-Z0-9_-]{1,64}$/.test(entry.id) ||
        ids.has(entry.id) ||
        typeof entry.assetSha256 !== "string" ||
        !/^[a-f0-9]{64}$/.test(entry.assetSha256) ||
        bytes.has(entry.assetSha256)
      )
        throw reject();
      const dir = await privateDir(join(root, entry.id));
      if (dir !== join(root, entry.id)) throw reject();
      const asset = await readPrivate(join(dir, "asset.bin"), MAX_ASSET_BYTES);
      if (digest(asset) !== entry.assetSha256) throw reject();
      const pixel = await decodedPixelDigest(asset);
      if (pixels.has(pixel)) throw reject();
      ids.add(entry.id);
      bytes.add(entry.assetSha256);
      pixels.add(pixel);
    }
    const index = Buffer.from(
      JSON.stringify({
        dataset: "VALIDATION",
        area: input.area,
        assetSha256: [...bytes].sort(),
        decodedPixelSha256: [...pixels].sort(),
      }),
    );
    if (index.length > MAX_DOCUMENT_BYTES) throw reject();
    const path = join(target, "validation-exclusions.json");
    // Exclusive, owner-only file creation. Never replace an existing index.
    const file = await open(
      path,
      constants.O_WRONLY |
        constants.O_CREAT |
        constants.O_EXCL |
        constants.O_NOFOLLOW,
      0o600,
    );
    try {
      await file.writeFile(index);
      await file.sync();
    } catch (error) {
      await file.close();
      await unlink(path);
      throw error;
    }
    await file.close();
    return {
      status: "VALIDATION_INDEX_PREPARED" as const,
      area: input.area,
      validationCount: bytes.size,
      validationIndexSha256: digest(index),
      humanReviewVerified: false,
      releaseApproved: false,
    };
  } catch {
    throw reject();
  }
}

// Offline only. A match proves byte integrity and exact-digest separation,
// not ownership, consent, reviewer identity, de-identification or quality.
// No DB, storage, network, provider call, activation or output files.
export async function preflightVisualReferenceBundle(input: {
  directory: string;
  repository: string;
  area: VisualArea;
  requireDecodedPixelIndex?: boolean;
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
    if (input.requireDecodedPixelIndex && !exclusions.pixels) throw reject();
    const seenPixels = new Set<string>();
    for (const entry of entries) {
      if (exclusions.bytes.has(entry.assetSha256)) throw reject();
      const dir = await privateDir(join(root, entry.id));
      if (dir !== join(root, entry.id)) throw reject();
      const asset = await readPrivate(join(dir, "asset.bin"), MAX_ASSET_BYTES);
      if (digest(asset) !== entry.assetSha256) throw reject();
      const pixel = await decodedPixelDigest(asset);
      if (seenPixels.has(pixel) || exclusions.pixels?.has(pixel))
        throw reject();
      seenPixels.add(pixel);
      for (const [filename, field] of Object.entries(evidenceFiles)) {
        const evidence = await readPrivate(
          join(dir, filename),
          MAX_DOCUMENT_BYTES,
        );
        if (digest(evidence) !== entry[field]) throw reject();
      }
    }
    return {
      status: exclusions.pixels
        ? ("BYTE_AND_PIXEL_INTEGRITY_CHECKED" as const)
        : ("BYTE_INTEGRITY_CHECKED" as const),
      area: reviewed.area,
      revision: reviewed.revision,
      referenceCount: entries.length,
      validationIndexSha256: digest(exclusionBytes),
      exactHoldoutDigestOverlap: false,
      decodedPixelOverlapChecked: !!exclusions.pixels,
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
