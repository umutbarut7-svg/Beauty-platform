import { it, expect, vi } from "vitest";
import { withUploadConsent } from "./visual-upload-consent";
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
