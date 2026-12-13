const { readFileSync } = require("node:fs");
const console = require("node:console");
const process = require("node:process");
const { URLSearchParams } = require("node:url");

const connections = { api: "8", worker: "4", migrate: "1" };

const commands = {
  api: ["dist/main.js"],
  worker: ["dist/worker.js"],
  migrate: ["node_modules/prisma/build/index.js", "migrate", "deploy"],
};

function productionEnvironment(mode, input, read = readFileSync) {
  if (!Object.hasOwn(commands, mode) || input.NODE_ENV !== "production") {
    throw new Error(
      "Expected a production api, worker, or migrate invocation.",
    );
  }
  if (
    !/^[a-z0-9-]+\.[a-z0-9-]+\.eu-north-1\.rds\.amazonaws\.com$/.test(
      input.ORZELL_DB_HOST ?? "",
    )
  ) {
    throw new Error("Expected a Stockholm RDS endpoint.");
  }
  if (input.DATABASE_URL || input.PREVIEW_CI_FIXTURE || input.DB_PASSWORD) {
    throw new Error("Remove inherited preview or database credentials.");
  }

  const base = "/run/orzell";
  const ca = `${base}/rds-ca.pem`;
  if (!read(ca, "utf8").includes("-----BEGIN CERTIFICATE-----")) {
    throw new Error("The mounted RDS CA bundle is missing or invalid.");
  }
  const migration = mode === "migrate";
  const user = migration ? "orzell_migrate" : "orzell_app";
  const password = read(`${base}/${user}-password`, "utf8").replace(
    /\r?\n$/,
    "",
  );
  if (!password || /[\r\n\0]/.test(password)) {
    throw new Error("The mounted database credential is empty or invalid.");
  }
  const parameters = new URLSearchParams({
    schema: "public",
    sslmode: "require",
    sslaccept: "strict",
    sslcert: ca,
    connection_limit: connections[mode],
    pool_timeout: "10",
  });
  const databaseUrl = `postgresql://${user}:${encodeURIComponent(password)}@${input.ORZELL_DB_HOST}:5432/orzell?${parameters}`;
  return { ...input, DATABASE_URL: databaseUrl };
}

if (require.main === module) {
  try {
    const mode = process.argv[2];
    const checked = productionEnvironment(mode, process.env);
    const command = commands[mode];
    const workerMode = checked.ORZELL_WORKER_MODE ?? "privacy-cleanup";
    if (mode === "worker" && !["privacy-cleanup", "full"].includes(workerMode))
      throw new Error("Invalid production worker mode.");
    const args =
      mode === "worker" && workerMode === "privacy-cleanup"
        ? [...command, "--privacy-cleanup"]
        : command;
    process.execve(process.execPath, [process.execPath, ...args], checked);
  } catch {
    console.error("ORZELL production startup or secret validation failed.");
    process.exitCode = 1;
  }
}

module.exports = { productionEnvironment };
