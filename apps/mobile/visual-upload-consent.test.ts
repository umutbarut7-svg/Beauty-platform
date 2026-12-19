import { it, expect, vi } from "vitest";
import {
  withUploadConsent,
  readReusableVisualConsent,
  confirmUnusedPhotoDiscard,
} from "./visual-upload-consent";
it("retains consent only for the validated session", async () => {
  const withdraw = vi.fn(),
    clear = vi.fn(),
    retry = vi.fn();
  const session = { id: "ok" };
  expect(
    await withUploadConsent(async () => session, withdraw, clear, retry),
  ).toBe(session);
  expect(withdraw).not.toHaveBeenCalled();
  expect(
    await withUploadConsent(async () => null, withdraw, clear, retry),
  ).toBeNull();
  expect(withdraw).toHaveBeenCalledOnce();
  expect(clear).toHaveBeenCalledOnce();
  expect(retry).not.toHaveBeenCalled();
});
it.each([true, false])(
  "withdraws on upload or session failure without masking the original error, confirmed=%s",
  async (confirmed) => {
    const original = new Error("upload failed");
    const withdraw = vi.fn(async () => {
        if (!confirmed) throw new Error("offline");
      }),
      clear = vi.fn(),
      retry = vi.fn();
    await expect(
      withUploadConsent(
        async () => {
          throw original;
        },
        withdraw,
        clear,
        retry,
      ),
    ).rejects.toBe(original);
    expect(withdraw).toHaveBeenCalledOnce();
    expect(clear).toHaveBeenCalledTimes(confirmed ? 1 : 0);
    expect(retry).toHaveBeenCalledTimes(confirmed ? 0 : 1);
  },
);

it("accepts only a valid current area-specific reusable grant, never a legacy grant", () => {
  const now = Date.parse("2026-12-18T18:00:00Z");
  const grant = {
    id: "grant",
    area: "HAIR",
    policyVersion: "v2",
    reusable: true,
    expiresAt: "2026-12-18T19:00:00Z",
  };
  expect(
    readReusableVisualConsent({ consent: grant }, "HAIR", "v2", now),
  ).toEqual(grant);
  expect(
    readReusableVisualConsent({ consent: null }, "HAIR", "v2", now),
  ).toBeNull();
  for (const invalid of [
    { ...grant, reusable: false },
    { ...grant, area: "NAIL" },
    { ...grant, policyVersion: "v1" },
    { ...grant, expiresAt: "2026-12-18T17:00:00Z" },
    { ...grant, id: "../bad" },
  ])
    expect(() =>
      readReusableVisualConsent({ consent: invalid }, "HAIR", "v2", now),
    ).toThrow();
});
it("accepts only a verified unused-photo discard or a preserved linked session", async () => {
  await expect(
    confirmUnusedPhotoDiscard(async () => ({ status: "LINKED" })),
  ).resolves.toBeUndefined();
  await expect(
    confirmUnusedPhotoDiscard(async () => ({
      status: "REVOKED",
      physicalErasure: "PENDING_WORKER",
    })),
  ).resolves.toBeUndefined();
  await expect(
    confirmUnusedPhotoDiscard(async () => ({ status: "REVOKED" })),
  ).rejects.toThrow();
});
