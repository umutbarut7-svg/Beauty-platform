import { Readable } from "node:stream";
import sharp from "sharp";
import { expect, it } from "vitest";
import { measureConsultationFrames } from "./consultation-calibration.js";

async function frame(level: number, source = "CAMERA", expected = "ACCEPT") {
  const data = Buffer.alloc(320 * 320);
  for (let i = 0; i < data.length; i++)
    data[i] = level || (Math.floor(i / 20) % 2 ? 80 : 150);
  const bytes = await sharp(data, {
    raw: { width: 320, height: 320, channels: 1 },
  })
    .png()
    .toBuffer();
  return JSON.stringify({
    area: "NAIL",
    source,
    expected,
    mime: "image/png",
    base64: bytes.toString("base64"),
  });
}
function run(...parts: string[]) {
  return measureConsultationFrames(
    Readable.from(parts.map((s) => Buffer.from(s))),
  );
}
it("measures both error directions per source without implying acceptance for unseen groups", async () => {
  const rows = await Promise.all([
    frame(0, "CAMERA", "REJECT"),
    frame(110),
    frame(120, "GALLERY", "REJECT"),
  ]);
  const data = rows.join("\r\n");
  const report = await run(data.slice(0, 23), data.slice(23));
  expect(report.frames).toBe(3);
  expect(report.groups).toHaveLength(6);
  expect(report.groups[0]).toMatchObject({
    falseAcceptRate: null,
    falseRejectRate: null,
  });
  expect(report.groups[4]).toMatchObject({
    area: "NAIL",
    source: "CAMERA",
    falseAcceptRate: 1,
    falseRejectRate: 1,
  });
  expect(report.groups[5]).toMatchObject({
    source: "GALLERY",
    trueReject: 1,
    falseAcceptRate: 0,
    falseRejectRate: null,
  });
  expect(JSON.stringify(report)).not.toContain("base64");
});
it("aborts on duplicate, missing or invalid data without counting it as a quality rejection", async () => {
  const item = await frame(122);
  for (const input of [
    "",
    item + "\n" + item,
    item.replace("NAIL", "OTHER"),
    item.replace("image/png", "image/jpeg"),
    item.replace("base64", "note"),
  ]) {
    await expect(run(input)).rejects.toThrow();
  }
});
it("lists missing reference labels separately from observed outcomes in all six groups", async () => {
  const samples: string[] = [];
  for (const area of ["HAIR", "SKIN", "NAIL"])
    for (const source of ["CAMERA", "GALLERY"])
      for (const expected of ["ACCEPT", "REJECT"]) {
        // Flat, distinct test frames are always quality rejections, including
        // where the reference label intentionally disagrees with the outcome.
        samples.push(
          (await frame(100 + samples.length, source, expected)).replace(
            "NAIL",
            area,
          ),
        );
      }
  const partial = await run(samples.slice(0, -1).join("\n"));
  expect(partial.missingLabels).toEqual([
    { area: "NAIL", source: "GALLERY", expected: "REJECT" },
  ]);
  expect(partial.groups[5]).toMatchObject({
    expectedAccept: 1,
    expectedReject: 0,
    falseReject: 1,
    falseAcceptRate: null,
  });
  const complete = await run(samples.join("\n"));
  expect(complete.missingLabels).toEqual([]);
  expect(complete.providerValidated).toBe(false);
  expect(complete.groups).toHaveLength(6);
  for (const g of complete.groups)
    expect(g).toMatchObject({
      expectedAccept: 1,
      expectedReject: 1,
      falseRejectRate: 1,
      trueReject: 1,
    });
  expect(JSON.stringify(complete)).not.toMatch(/base64|image\/png|digest/);
});

it("rejects re-encoded copies across areas and sources even when the frame fails quality", async () => {
  for (const level of [0, 122]) {
    const original = await frame(level);
    const record = JSON.parse(original) as { base64: string };
    const reencoded = await sharp(Buffer.from(record.base64, "base64"))
      .png({ compressionLevel: 0 })
      .toBuffer();
    expect(reencoded.toString("base64")).not.toEqual(record.base64);
    const repeated = JSON.stringify({
      ...record,
      area: "SKIN",
      source: "GALLERY",
      base64: reencoded.toString("base64"),
    });
    await expect(run(original + "\n" + repeated)).rejects.toThrow(
      "Duplicate frame",
    );
  }
});
