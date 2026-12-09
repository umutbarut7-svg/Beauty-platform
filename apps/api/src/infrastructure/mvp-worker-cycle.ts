type JobQueue = { processNext(registeredOnly: boolean): Promise<boolean> };
type DemandQueue = { processAutoCheck(): Promise<void> };

export async function runMvpWorkerCycle(
  jobs: JobQueue,
  demands: DemandQueue,
  options: { demandEnabled: boolean; stopping(): boolean },
): Promise<boolean> {
  if (options.stopping()) return false;
  // Never claim jobs intended for another worker. Demand auto-check is opt-in
  // independently of Passport processing, including after worker restarts.
  const processed = await jobs.processNext(true);
  if (options.demandEnabled && !options.stopping())
    await demands.processAutoCheck();
  return processed;
}
