import { expect, it, vi } from "vitest";
import {
  photoTransferWindow,
  withUploadConsent,
} from "./visual-upload-consent";
it("allows native picker transitions but invalidates prepared data after background and return", () => {
  const visibility = { current: 0 };
  visibility.current++;
  const ready = photoTransferWindow(visibility, () => "active");
  expect(ready()).toBe(true);
  visibility.current++;
  expect(ready()).toBe(false);
});
it.each(["inactive", "background"])(
  "stops during %s even before an event arrives",
  (state) => {
    let value = state;
    const ready = photoTransferWindow({ current: 0 }, () => value);
    expect(ready()).toBe(false);
    value = "active";
    expect(ready()).toBe(false);
  },
);
it.each([true, false])(
  "withdraws only the new grant on interruption and reports withdrawal uncertainty (success %s)",
  async (success) => {
    const visibility = { current: 0 };
    const ready = photoTransferWindow(visibility, () => "active");
    const startSession = vi.fn(),
      withdraw = vi.fn(async () => {
        if (!success) throw Error("offline");
      }),
      cleared = vi.fn(),
      pending = vi.fn();
    const result = await withUploadConsent(
      async () => {
        await Promise.resolve();
        visibility.current++;
        if (!ready()) return null;
        return startSession();
      },
      withdraw,
      cleared,
      pending,
    );
    expect(result).toBeNull();
    expect(startSession).not.toHaveBeenCalled();
    expect(withdraw).toHaveBeenCalledTimes(1);
    expect(cleared).toHaveBeenCalledTimes(success ? 1 : 0);
    expect(pending).toHaveBeenCalledTimes(success ? 0 : 1);
  },
);
