import { expect, it, vi } from "vitest";
import { confirmWithdrawal, withUploadConsent } from "./visual-upload-consent";
it("requires the revocation receipt before discarding the recovery action", async () => {
  const acknowledged = vi.fn();
  const uncertain = vi.fn();
  for (const response of [
    null,
    {},
    { status: "ACTIVE", physicalErasure: "PENDING_WORKER" },
    { status: "REVOKED" },
  ]) {
    await withUploadConsent(
      async () => null,
      () => confirmWithdrawal(async () => response),
      acknowledged,
      uncertain,
    );
  }
  expect(acknowledged).not.toHaveBeenCalled();
  expect(uncertain).toHaveBeenCalledTimes(4);
});
it("accepts revoked access with pending erasure and never replays a lost response", async () => {
  const lost = vi.fn(async () => {
    throw new Error("offline");
  });
  await expect(confirmWithdrawal(lost)).rejects.toThrow("offline");
  expect(lost).toHaveBeenCalledTimes(1);
  await expect(
    confirmWithdrawal(async () => ({
      status: "REVOKED",
      physicalErasure: "PENDING_WORKER",
    })),
  ).resolves.toBeUndefined();
});
