import { describe, expect, it, vi } from "vitest";
import {
  parseReviewPage,
  readReviewQueue,
  cancelPreparedReview,
  inspectRecoveryEvidence,
  resolveRecordedReview,
  parseReviewEvidence,
} from "./recovery-review";
const row = {
  id: "operation",
  businessId: "a",
  actorId: "operator",
  domain: "SALES",
  kind: "staff-payment",
  status: "PREPARED",
  createdAt: "2026-12-09T08:00:00Z",
  updatedAt: "2026-12-09T08:01:00Z",
};
const page = { businessId: "a", items: [row], nextCursor: null };
describe("supervisory review client", () => {
  it("validates tenant and pending state", () => {
    expect(parseReviewPage(page, "a").items[0]).toMatchObject({
      id: "operation",
      status: "PREPARED",
    });
    expect(() => parseReviewPage(page, "b")).toThrow();
    expect(() =>
      parseReviewPage(
        { ...page, items: [{ ...row, status: "COMPLETED" }] },
        "a",
      ),
    ).toThrow();
    expect(() =>
      parseReviewPage({ ...page, items: [row, row] }, "a"),
    ).toThrow();
  });
  it("reads only the scoped queue and rejects a repeated cursor", async () => {
    const request = vi.fn().mockResolvedValue(page);
    await readReviewQueue({ request }, "a");
    await expect(
      readReviewQueue({ request }, "a", "operation"),
    ).rejects.toThrow();
    expect(request.mock.calls).toEqual([
      ["/businesses/a/financial/recovery-review"],
      ["/businesses/a/financial/recovery-review?after=operation"],
    ]);
  });
  it("refuses to cancel dispatched work and checks the cancellation receipt", async () => {
    const request = vi.fn().mockResolvedValue({
      businessId: "a",
      id: "operation",
      status: "CANCELLED",
      reason: "ENTRY_CORRECTION",
    });
    const item = parseReviewPage(page, "a").items[0]!;
    await expect(
      cancelPreparedReview(
        { request },
        "a",
        { ...item, status: "DISPATCHED" },
        "ENTRY_CORRECTION",
      ),
    ).rejects.toThrow();
    expect(request).not.toHaveBeenCalled();
    await cancelPreparedReview({ request }, "a", item, "ENTRY_CORRECTION");
    expect(request).toHaveBeenCalledExactlyOnceWith(
      "/businesses/a/financial/recovery-review/operation/cancel-prepared",
      "POST",
      { reason: "ENTRY_CORRECTION" },
    );
  });
});

describe("internal evidence review", () => {
  const item = parseReviewPage(
    { ...page, items: [{ ...row, status: "DISPATCHED" }] },
    "a",
  ).items[0]!;
  const evidence = {
    businessId: "a",
    id: "operation",
    status: "RECORDED",
    resultId: "receipt",
    source: "INTERNAL_RECORDS_ONLY",
  };
  it("never treats absence, mismatches or unsupported records as completion evidence", async () => {
    const request = vi.fn();
    for (const status of ["NOT_FOUND", "MISMATCH", "UNSUPPORTED"]) {
      const parsed = parseReviewEvidence(
        { ...evidence, status, resultId: null },
        "a",
        "operation",
      );
      await expect(
        resolveRecordedReview({ request }, "a", item, parsed),
      ).rejects.toThrow("positive evidence");
    }
    expect(request).not.toHaveBeenCalled();
  });
  it("inspects and completes only the exact positive internal record", async () => {
    const request = vi
      .fn()
      .mockResolvedValueOnce(evidence)
      .mockResolvedValueOnce({ ...evidence, status: "COMPLETED" });
    const found = await inspectRecoveryEvidence({ request }, "a", item);
    await resolveRecordedReview({ request }, "a", item, found);
    expect(request.mock.calls).toEqual([
      ["/businesses/a/financial/recovery-review/operation/evidence"],
      [
        "/businesses/a/financial/recovery-review/operation/resolve-recorded",
        "POST",
        { resultId: "receipt" },
      ],
    ]);
  });
  it("rejects foreign evidence and false external verification", () => {
    expect(() =>
      parseReviewEvidence({ ...evidence, businessId: "b" }, "a", "operation"),
    ).toThrow();
    expect(() =>
      parseReviewEvidence(
        { ...evidence, source: "BANK_VERIFIED" },
        "a",
        "operation",
      ),
    ).toThrow();
    expect(() =>
      parseReviewEvidence({ ...evidence, resultId: null }, "a", "operation"),
    ).toThrow();
  });
});
