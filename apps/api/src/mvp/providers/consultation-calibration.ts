import { requireConsultationPhotoQuality } from "./consultation-photo-quality.js";
import { createHash } from "node:crypto";
import { BadRequestException } from "@nestjs/common";
import { MAX_PHOTO_BYTES, PrivatePhotoStore } from "./private-photo-store.js";

const areas = ["HAIR", "SKIN", "NAIL"];
const sources = ["CAMERA", "GALLERY"];
const limit = 4 * Math.ceil(MAX_PHOTO_BYTES / 3) + 256;

async function* records(input: AsyncIterable<Buffer>) {
  let pending = "";
  for await (const chunk of input) {
    const parts = chunk.toString("latin1").split("\n");
    for (const [index, part] of parts.entries()) {
      if (index > 0) {
        yield JSON.parse(pending) as unknown;
        pending = "";
      }
      if (pending.length + part.length > limit)
        throw new Error("Record too large");
      pending += part;
    }
  }
  if (pending) yield JSON.parse(pending) as unknown;
}

// Local measurement only. Never write individual outcomes, identifiers or images.
// The labels describe technical usability, not a cosmetic or medical assessment.
export async function measureConsultationFrames(input: AsyncIterable<Buffer>) {
  const store = new PrivatePhotoStore();
  const seen = new Set<string>();
  const groups = areas.flatMap((area) =>
    sources.map((source) => ({
      area,
      source,
      trueAccept: 0,
      trueReject: 0,
      falseAccept: 0,
      falseReject: 0,
      failedAfterUpload: 0,
    })),
  );
  for await (const record of records(input)) {
    if (!record || typeof record !== "object" || Array.isArray(record))
      throw new Error("Invalid record");
    const { area, source, expected, mime, base64 } = record as Record<
      string,
      unknown
    >;
    const group = groups.find((g) => g.area === area && g.source === source);
    if (
      !group ||
      Object.keys(record).length !== 5 ||
      (expected !== "ACCEPT" && expected !== "REJECT") ||
      (mime !== "image/jpeg" && mime !== "image/png") ||
      typeof base64 !== "string"
    )
      throw new Error("Invalid label");
    const bytes = Buffer.from(base64, "base64");
    if (
      !bytes.length ||
      bytes.length > MAX_PHOTO_BYTES ||
      bytes.toString("base64") !== base64
    )
      throw new Error("Invalid frame");
    // Count the sanitized provider input once, even if only metadata,
    // compression or a camera/gallery label changed. Include rejected frames.
    const jpeg = await store.normalize(bytes, mime);
    const digest = createHash("sha256").update(jpeg).digest("hex");
    if (seen.has(digest)) throw new Error("Duplicate frame");
    seen.add(digest);
    let uploaded = false;
    try {
      await requireConsultationPhotoQuality(jpeg);
      uploaded = true;
      // Re-encode once more as on a sanitized read before provider dispatch.
      await store.normalize(jpeg, "image/jpeg", true);
      if (expected === "ACCEPT") group.trueAccept++;
      else group.falseAccept++;
    } catch (error) {
      if (
        !(error instanceof BadRequestException) ||
        error.message !== "PHOTO_QUALITY_INSUFFICIENT"
      )
        throw error;
      if (uploaded) group.failedAfterUpload++;
      if (expected === "ACCEPT") group.falseReject++;
      else group.trueReject++;
    }
  }
  if (!seen.size) throw new Error("Empty dataset");
  return {
    frames: seen.size,
    providerValidated: false,
    // Coverage alone says nothing about sample size, error thresholds or model acceptance.
    missingLabels: groups.flatMap((g) => [
      ...(g.trueAccept + g.falseReject === 0
        ? [{ area: g.area, source: g.source, expected: "ACCEPT" }]
        : []),
      ...(g.trueReject + g.falseAccept === 0
        ? [{ area: g.area, source: g.source, expected: "REJECT" }]
        : []),
    ]),
    groups: groups.map((g) => ({
      ...g,
      expectedAccept: g.trueAccept + g.falseReject,
      expectedReject: g.trueReject + g.falseAccept,
      falseAcceptRate:
        g.trueReject + g.falseAccept
          ? g.falseAccept / (g.trueReject + g.falseAccept)
          : null,
      falseRejectRate:
        g.trueAccept + g.falseReject
          ? g.falseReject / (g.trueAccept + g.falseReject)
          : null,
    })),
  };
}
