import { NestFactory } from "@nestjs/core";
import { writeFile } from "node:fs/promises";
import { setTimeout as delay } from "node:timers/promises";
import { AppModule } from "./app.module.js";
import { BackgroundJobsService } from "./infrastructure/background-jobs.service.js";
import { CustomerResultDemandService } from "./discovery/customer-result-demand.js";
import { loadRuntimeConfig } from "./infrastructure/config.js";
import { PhotoMaintenanceService } from "./mvp/photo-maintenance.service.js";
import { runMvpWorkerCycle } from "./infrastructure/mvp-worker-cycle.js";

async function main() {
  const cleanupOnly = process.argv.includes("--privacy-cleanup");
  if (
    (!cleanupOnly && process.env.STAGE33_MVP_ENABLED !== "true") ||
    process.env.MVP_WORKER_ENABLED !== "true"
  )
    throw new Error("MVP_WORKER_DISABLED");
  const heartbeat = process.env.ORZELL_WORKER_HEARTBEAT === "true";
  loadRuntimeConfig();
  const app = await NestFactory.createApplicationContext(AppModule);
  const jobs = app.get(BackgroundJobsService);
  const demands = app.get(CustomerResultDemandService);
  const maintenance = app.get(PhotoMaintenanceService);
  let nextSweep = 0;
  let nextHeartbeat = 0;
  const abort = new AbortController();
  const stop = () => {
    abort.abort();
    jobs.onModuleDestroy();
  };
  process.once("SIGTERM", stop);
  process.once("SIGINT", stop);
  try {
    while (!abort.signal.aborted) {
      if (
        Date.now() >= nextSweep &&
        (cleanupOnly || process.env.MVP_PRIVACY_CLEANUP_ENABLED === "true")
      ) {
        await maintenance.sweep();
        nextSweep = Date.now() + 60_000;
      }
      const processed =
        cleanupOnly || abort.signal.aborted
          ? false
          : await runMvpWorkerCycle(jobs, demands, {
              demandEnabled:
                process.env.MVP_DEMAND_AUTO_CHECK_ENABLED === "true",
              stopping: () => abort.signal.aborted,
            });
      if (heartbeat && !abort.signal.aborted && Date.now() >= nextHeartbeat) {
        await writeFile("/tmp/orzell-worker-heartbeat", "", { mode: 0o600 });
        nextHeartbeat = Date.now() + 5000;
      }
      if (process.argv.includes("--once")) break;
      if (!processed && !abort.signal.aborted)
        await delay(5000, undefined, { signal: abort.signal }).catch(
          (error: unknown) => {
            if (!abort.signal.aborted) throw error;
          },
        );
    }
  } finally {
    process.off("SIGTERM", stop);
    process.off("SIGINT", stop);
    await app.close();
  }
}

void main().catch(() => {
  console.error("MVP worker startup or processing failed");
  process.exitCode = 1;
});
