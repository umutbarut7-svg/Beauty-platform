import { describe, expect, it, vi } from "vitest";
import { runMvpWorkerCycle } from "./mvp-worker-cycle.js";

describe("MVP worker cycle", () => {
  it("claims registered handlers only and leaves demand checks off by default", async () => {
    const jobs = { processNext: vi.fn(async () => true) };
    const demands = { processAutoCheck: vi.fn(async () => {}) };
    await expect(
      runMvpWorkerCycle(jobs, demands, {
        demandEnabled: false,
        stopping: () => false,
      }),
    ).resolves.toBe(true);
    expect(jobs.processNext).toHaveBeenCalledExactlyOnceWith(true);
    expect(demands.processAutoCheck).not.toHaveBeenCalled();
  });

  it("processes opted-in demand checks even while passport jobs are present", async () => {
    const jobs = { processNext: vi.fn(async () => true) };
    const demands = { processAutoCheck: vi.fn(async () => {}) };
    await runMvpWorkerCycle(jobs, demands, {
      demandEnabled: true,
      stopping: () => false,
    });
    expect(demands.processAutoCheck).toHaveBeenCalledTimes(1);
  });

  it("does not begin a new demand operation during shutdown", async () => {
    let stopping = false;
    const jobs = {
      processNext: vi.fn(async () => {
        stopping = true;
        return true;
      }),
    };
    const demands = { processAutoCheck: vi.fn(async () => {}) };
    const options = { demandEnabled: true, stopping: () => stopping };
    await runMvpWorkerCycle(jobs, demands, options);
    await expect(runMvpWorkerCycle(jobs, demands, options)).resolves.toBe(
      false,
    );
    expect(jobs.processNext).toHaveBeenCalledTimes(1);
    expect(demands.processAutoCheck).not.toHaveBeenCalled();
  });
});
