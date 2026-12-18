import { createHash } from "node:crypto";
import {
  chmod,
  link,
  mkdir,
  mkdtemp,
  rm,
  readFile,
  stat,
  symlink,
  writeFile,
} from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import sharp from "sharp";
import { afterEach, expect, it } from "vitest";
import type { VisualArea } from "@beauty-platform/types";
import { reviewReferenceManifest } from "./visual-reference-library.js";
import {
  preflightVisualReferenceBundle,
  buildVisualValidationIndex,
} from "./visual-reference-preflight.js";

const roots: string[] = [];
afterEach(async () => {
  await Promise.all(
    roots.splice(0).map((root) => rm(root, { recursive: true, force: true })),
  );
});
const hash = (bytes: Buffer) =>
  createHash("sha256").update(bytes).digest("hex");
const privateFile = (path: string, bytes: string | Buffer) =>
  writeFile(path, bytes, { mode: 0o600 });
const tags = {
  HAIR: "wavy texture",
  SKIN: "cosmetic texture appearance",
  NAIL: "visible nail shape",
} as const;

async function fixture(area: VisualArea = "HAIR") {
  const parent = await mkdtemp(join(tmpdir(), "synthetic-reference-"));
  roots.push(parent);
  const directory = join(parent, "bundle"),
    repository = join(parent, "repo");
  await mkdir(directory, { mode: 0o700 });
  await mkdir(repository, { mode: 0o700 });
  const entryDir = join(directory, "synthetic-entry");
  await mkdir(entryDir, { mode: 0o700 });
  // Generated solid-colour bytes, not an approved example or real photo.
  const asset = await sharp({
    create: { width: 20, height: 20, channels: 3, background: "#bbaa99" },
  })
    .png()
    .toBuffer();
  const evidence = Object.fromEntries(
    [
      "license-proof.bin",
      "permission-proof.bin",
      "privacy-proof.bin",
      "expert-review.bin",
    ].map((name) => [name, Buffer.from("synthetic-not-proof-" + name)]),
  );
  await privateFile(join(entryDir, "asset.bin"), asset);
  for (const [name, bytes] of Object.entries(evidence))
    await privateFile(join(entryDir, name), bytes);
  const manifest = {
    dataset: "REFERENCE",
    area,
    version: "synthetic-v1",
    entries: [
      {
        id: "synthetic-entry",
        assetSha256: hash(asset),
        sourceKind: "LICENSED_WEB",
        sourceLocator: "https://example.test/sample",
        license: "SYNTHETIC-ONLY",
        licenseEvidenceSha256: hash(evidence["license-proof.bin"]!),
        permissionEvidenceSha256: hash(evidence["permission-proof.bin"]!),
        privacyEvidenceSha256: hash(evidence["privacy-proof.bin"]!),
        expertReviewSha256: hash(evidence["expert-review.bin"]!),
        expertRef: "synthetic-expert",
        purpose: "COSMETIC_CONTEXT",
        permission: "NONIDENTIFYING_LABELS_REVIEWED",
        tags: [tags[area]],
      },
    ],
  };
  const saveManifest = () =>
    privateFile(join(directory, "manifest.json"), JSON.stringify(manifest));
  const saveExclusions = (assetSha256: string[], dataset = "VALIDATION") =>
    privateFile(
      join(directory, "validation-exclusions.json"),
      JSON.stringify({ dataset, area, assetSha256 }),
    );
  await saveManifest();
  await saveExclusions(["f".repeat(64)]);
  return {
    directory,
    repository,
    area,
    entryDir,
    manifest,
    asset,
    saveManifest,
    saveExclusions,
    check: () =>
      preflightVisualReferenceBundle({ directory, repository, area }),
  };
}

it.each(["HAIR", "SKIN", "NAIL"] as const)(
  "checks exact %s asset and evidence bytes without approving the release",
  async (area) => {
    const f = await fixture(area);
    const revision = reviewReferenceManifest(f.manifest, area).revision;
    expect(await f.check()).toEqual({
      status: "BYTE_INTEGRITY_CHECKED",
      area,
      revision,
      referenceCount: 1,
      validationIndexSha256: hash(
        Buffer.from(
          JSON.stringify({
            dataset: "VALIDATION",
            area,
            assetSha256: ["f".repeat(64)],
          }),
        ),
      ),
      exactHoldoutDigestOverlap: false,
      decodedPixelOverlapChecked: false,
      humanReviewVerified: false,
      independentQualityValidated: false,
      releaseApproved: false,
      providerValidated: false,
    });
  },
);

it("rejects altered evidence, mismatched assets and missing inputs without leaking file paths", async () => {
  const f = await fixture();
  const proof = join(f.entryDir, "expert-review.bin");
  await privateFile(proof, "changed-private-evidence");
  await expect(f.check()).rejects.toThrow(
    /^VISUAL_REFERENCE_PREFLIGHT_REJECTED$/,
  );
  await privateFile(proof, "synthetic-not-proof-expert-review.bin");
  await privateFile(join(f.entryDir, "asset.bin"), "not-same-asset");
  await expect(f.check()).rejects.toThrow(
    /^VISUAL_REFERENCE_PREFLIGHT_REJECTED$/,
  );
  await privateFile(join(f.entryDir, "asset.bin"), f.asset);
  await rm(proof);
  await expect(f.check()).rejects.toThrow(
    /^VISUAL_REFERENCE_PREFLIGHT_REJECTED$/,
  );
});

it("rejects holdout overlap, empty exclusion sets and live-customer datasets", async () => {
  const f = await fixture();
  await f.saveExclusions([hash(f.asset)]);
  await expect(f.check()).rejects.toThrow(
    "VISUAL_REFERENCE_PREFLIGHT_REJECTED",
  );
  await f.saveExclusions([]);
  await expect(f.check()).rejects.toThrow(
    "VISUAL_REFERENCE_PREFLIGHT_REJECTED",
  );
  await f.saveExclusions(["e".repeat(64)], "LIVE_CUSTOMER");
  await expect(f.check()).rejects.toThrow(
    "VISUAL_REFERENCE_PREFLIGHT_REJECTED",
  );
  await f.saveExclusions(["e".repeat(64)]);
  f.manifest.dataset = "LIVE_CUSTOMER";
  await f.saveManifest();
  await expect(f.check()).rejects.toThrow(
    "VISUAL_REFERENCE_PREFLIGHT_REJECTED",
  );
});

it("refuses a nonimage or an embedded EXIF asset even if its declared hash matches", async () => {
  const f = await fixture();
  const assetFile = join(f.entryDir, "asset.bin");
  const bogus = Buffer.from("not-an-image");
  await privateFile(assetFile, bogus);
  f.manifest.entries[0]!.assetSha256 = hash(bogus);
  await f.saveManifest();
  await expect(f.check()).rejects.toThrow(
    "VISUAL_REFERENCE_PREFLIGHT_REJECTED",
  );
  const exif = await sharp(f.asset)
    .jpeg()
    .withMetadata({ exif: { IFD0: { Artist: "synthetic" } } })
    .toBuffer();
  expect((await sharp(exif).metadata()).exif).toBeDefined();
  await privateFile(assetFile, exif);
  f.manifest.entries[0]!.assetSha256 = hash(exif);
  await f.saveManifest();
  await expect(f.check()).rejects.toThrow(
    "VISUAL_REFERENCE_PREFLIGHT_REJECTED",
  );
});

it("refuses checkout-local, nonprivate and linked artifacts", async () => {
  const f = await fixture();
  await expect(
    preflightVisualReferenceBundle({ ...f, repository: f.directory }),
  ).rejects.toThrow("VISUAL_REFERENCE_PREFLIGHT_REJECTED");
  const asset = join(f.entryDir, "asset.bin");
  await chmod(asset, 0o644);
  await expect(f.check()).rejects.toThrow(
    "VISUAL_REFERENCE_PREFLIGHT_REJECTED",
  );
  await chmod(asset, 0o600);
  const original = join(f.directory, "original.bin");
  await privateFile(original, f.asset);
  await rm(asset);
  await symlink(original, asset);
  await expect(f.check()).rejects.toThrow(
    "VISUAL_REFERENCE_PREFLIGHT_REJECTED",
  );
  await rm(asset);
  await link(original, asset);
  await expect(f.check()).rejects.toThrow(
    "VISUAL_REFERENCE_PREFLIGHT_REJECTED",
  );
});

async function holdout(area: VisualArea, asset: Buffer) {
  const parent = await mkdtemp(join(tmpdir(), "synthetic-holdout-"));
  roots.push(parent);
  const directory = join(parent, "private-holdout");
  await mkdir(directory, { mode: 0o700 });
  await mkdir(join(directory, "sample"), { mode: 0o700 });
  await privateFile(join(directory, "sample", "asset.bin"), asset);
  await privateFile(
    join(directory, "validation-manifest.json"),
    JSON.stringify({
      dataset: "VALIDATION",
      area,
      entries: [{ id: "sample", assetSha256: hash(asset) }],
    }),
  );
  return directory;
}

it("generates a private independent index and rejects the same decoded pixels even with different file bytes", async () => {
  const f = await fixture();
  const indexPath = join(f.directory, "validation-exclusions.json");
  const strict = () =>
    preflightVisualReferenceBundle({ ...f, requireDecodedPixelIndex: true });
  await expect(strict()).rejects.toThrow("VISUAL_REFERENCE_PREFLIGHT_REJECTED");
  await rm(indexPath);
  // Same pixel content, lossless PNG with a different compression level.
  const reencoded = await sharp(f.asset)
    .png({ compressionLevel: 0 })
    .toBuffer();
  expect(hash(reencoded)).not.toBe(hash(f.asset));
  const privateHoldout = await holdout(f.area, reencoded);
  const input = {
    directory: privateHoldout,
    referenceDirectory: f.directory,
    repository: f.repository,
    area: f.area,
  };
  const result = await buildVisualValidationIndex(input);
  expect(result).toMatchObject({
    status: "VALIDATION_INDEX_PREPARED",
    validationCount: 1,
    humanReviewVerified: false,
    releaseApproved: false,
  });
  expect((await stat(indexPath)).mode & 0o777).toBe(0o600);
  const index = JSON.parse(await readFile(indexPath, "utf8"));
  expect(index.assetSha256).toEqual([hash(reencoded)]);
  expect(index.decodedPixelSha256).toHaveLength(1);
  expect(result.validationIndexSha256).toBe(hash(await readFile(indexPath)));
  await expect(strict()).rejects.toThrow("VISUAL_REFERENCE_PREFLIGHT_REJECTED");
  await expect(buildVisualValidationIndex(input)).rejects.toThrow(
    "VISUAL_REFERENCE_PREFLIGHT_REJECTED",
  );
  expect(hash(await readFile(indexPath))).toBe(result.validationIndexSha256);
});

it("admits a distinct synthetic holdout with a strict pixel index without asserting human review or live provider quality", async () => {
  const f = await fixture("NAIL");
  const other = await sharp({
    create: { width: 20, height: 20, channels: 3, background: "#001122" },
  })
    .png()
    .toBuffer();
  const directory = await holdout(f.area, other);
  await rm(join(f.directory, "validation-exclusions.json"));
  await expect(
    buildVisualValidationIndex({
      directory,
      referenceDirectory: directory,
      repository: f.repository,
      area: f.area,
    }),
  ).rejects.toThrow("VISUAL_REFERENCE_PREFLIGHT_REJECTED");
  await expect(
    buildVisualValidationIndex({
      directory,
      referenceDirectory: f.directory,
      repository: f.repository,
      area: "SKIN",
    }),
  ).rejects.toThrow("VISUAL_REFERENCE_PREFLIGHT_REJECTED");
  await buildVisualValidationIndex({
    directory,
    referenceDirectory: f.directory,
    repository: f.repository,
    area: f.area,
  });
  expect(
    await preflightVisualReferenceBundle({
      ...f,
      requireDecodedPixelIndex: true,
    }),
  ).toMatchObject({
    status: "BYTE_AND_PIXEL_INTEGRITY_CHECKED",
    decodedPixelOverlapChecked: true,
    independentQualityValidated: false,
    humanReviewVerified: false,
    releaseApproved: false,
    providerValidated: false,
  });
  const indexPath = join(f.directory, "validation-exclusions.json");
  const index = JSON.parse(await readFile(indexPath, "utf8"));
  await privateFile(
    indexPath,
    JSON.stringify({ ...index, decodedPixelSha256: [] }),
  );
  await expect(
    preflightVisualReferenceBundle({ ...f, requireDecodedPixelIndex: true }),
  ).rejects.toThrow("VISUAL_REFERENCE_PREFLIGHT_REJECTED");
});

it("rejects unverified holdout bytes and duplicate decoded pixels without creating an index", async () => {
  const f = await fixture();
  const indexPath = join(f.directory, "validation-exclusions.json");
  await rm(indexPath);
  const directory = await holdout(f.area, f.asset);
  const input = {
    directory,
    referenceDirectory: f.directory,
    repository: f.repository,
    area: f.area,
  };
  const different = await sharp(f.asset)
    .png({ compressionLevel: 0 })
    .toBuffer();
  await privateFile(join(directory, "sample", "asset.bin"), different);
  await expect(buildVisualValidationIndex(input)).rejects.toThrow(
    "VISUAL_REFERENCE_PREFLIGHT_REJECTED",
  );
  await expect(stat(indexPath)).rejects.toThrow();
  await privateFile(join(directory, "sample", "asset.bin"), f.asset);
  await mkdir(join(directory, "another"), { mode: 0o700 });
  await privateFile(join(directory, "another", "asset.bin"), different);
  await privateFile(
    join(directory, "validation-manifest.json"),
    JSON.stringify({
      dataset: "VALIDATION",
      area: f.area,
      entries: [
        { id: "sample", assetSha256: hash(f.asset) },
        { id: "another", assetSha256: hash(different) },
      ],
    }),
  );
  await expect(buildVisualValidationIndex(input)).rejects.toThrow(
    "VISUAL_REFERENCE_PREFLIGHT_REJECTED",
  );
  await expect(stat(indexPath)).rejects.toThrow();
});
