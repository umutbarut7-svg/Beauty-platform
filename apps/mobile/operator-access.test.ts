import { expect, it, vi } from "vitest";
import { operatorAccess } from "./operator-access";

it("locks on background and ignores an old grant after revocation or logout", async () => {
  let finish!: (rows: string[]) => void;
  const old = new Promise<string[]>((resolve) => {
    finish = resolve;
  });
  function read() {
    return Promise.resolve([] as string[]);
  }
  const publish = vi.fn();
  const gate = operatorAccess(vi.fn(read).mockReturnValueOnce(old), publish);
  gate.change(true);
  gate.change(false);
  expect(publish).toHaveBeenLastCalledWith("locked");
  gate.change(true);
  await Promise.resolve();
  finish(["old"]);
  await old;
  expect(publish).toHaveBeenLastCalledWith("ready", []);
  gate.change(false);
  gate.change(true);
  gate.dispose();
  await Promise.resolve();
  expect(publish).toHaveBeenLastCalledWith("locked");
});
it("coalesces retry taps and does not retry while inactive", async () => {
  const read = vi
    .fn(async () => ["current"])
    .mockRejectedValueOnce(new Error());
  const publish = vi.fn();
  const gate = operatorAccess(read, publish);
  gate.change(true);
  await Promise.resolve();
  expect(publish).toHaveBeenLastCalledWith("failed");
  await Promise.all([gate.refresh(), gate.refresh()]);
  expect(publish).toHaveBeenLastCalledWith("ready", ["current"]);
  gate.change(false);
  await gate.refresh();
  expect(read).toHaveBeenCalledTimes(2);
});
