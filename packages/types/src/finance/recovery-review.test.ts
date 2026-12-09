import { describe, it, expect, vi } from "vitest";
import {
  cancelPreparedReview,
  resolveRecordedReview,
  type ReviewItem,
} from "./recovery-review.js";
const item: ReviewItem = {
  id: "o",
  actorId: "u",
  domain: "CASH",
  kind: "movement",
  status: "DISPATCHED",
  createdAt: "2026-12-09T10:00:00Z",
  updatedAt: "2026-12-09T10:00:00Z",
};
describe("web recovery review guards", () => {
  it("never cancels a dispatched operation or resolves missing evidence", async () => {
    const request = vi.fn();
    await expect(
      cancelPreparedReview({ request }, "b", item, "ENTRY_CORRECTION"),
    ).rejects.toThrow();
    await expect(
      resolveRecordedReview({ request }, "b", item, {
        id: "o",
        status: "NOT_FOUND",
        resultId: null,
      }),
    ).rejects.toThrow();
    expect(request).not.toHaveBeenCalled();
  });
  it("requires exact internal record and scoped receipt", async () => {
    const evidence = { id: "o", status: "RECORDED" as const, resultId: "m" };
    const request = vi
      .fn()
      .mockResolvedValueOnce({
        businessId: "b",
        id: "o",
        status: "COMPLETED",
        resultId: "m",
        source: "INTERNAL_RECORDS_ONLY",
      })
      .mockResolvedValueOnce({
        businessId: "other",
        id: "o",
        status: "COMPLETED",
        resultId: "m",
        source: "INTERNAL_RECORDS_ONLY",
      });
    await expect(
      resolveRecordedReview({ request }, "b", item, evidence),
    ).resolves.toBeUndefined();
    await expect(
      resolveRecordedReview({ request }, "b", item, evidence),
    ).rejects.toThrow("receipt");
  });
});
