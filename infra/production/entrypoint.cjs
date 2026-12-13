const { readFileSync } = require("node:fs");
const { spawn } = require("node:child_process");
const { createRequire } = require("node:module");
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

const runtimeRequire = createRequire("/bootstrap/entrypoint.cjs");

async function readOpenAiParameter() {
  const { SSMClient, GetParameterCommand } = runtimeRequire(
    "@aws-sdk/client-ssm",
  );
  const client = new SSMClient({
    region: "eu-north-1",
    endpoint: "https://ssm.eu-north-1.amazonaws.com",
    maxAttempts: 1,
  });
  try {
    return (
      await client.send(
        new GetParameterCommand({
          Name: "/orzell/production/openai-api-key",
          WithDecryption: true,
        }),
        { abortSignal: globalThis.AbortSignal.timeout(10000) },
      )
    ).Parameter;
  } finally {
    client.destroy();
  }
}

async function bindOpenAi(mode, input, read = readOpenAiParameter) {
  if (input.OPENAI_API_KEY) {
    throw new Error(
      "Production OpenAI credentials must come from the production parameter.",
    );
  }
  const enabled =
    input.MVP_AI_ENABLED === "true" ||
    input.MVP_AI_LIVE_EMBEDDING_PILOT_ENABLED === "true";
  if (mode === "migrate" || !enabled) return input;
  if (
    input.ORZELL_OPENAI_SSM_ENABLED !== "true" ||
    !/^\d{12}$/.test(input.ORZELL_AWS_ACCOUNT ?? "")
  ) {
    throw new Error("No approved production OpenAI parameter binding.");
  }
  const parameter = await read();
  const name = "/orzell/production/openai-api-key";
  if (
    parameter?.Name !== name ||
    parameter.ARN !==
      `arn:aws:ssm:eu-north-1:${input.ORZELL_AWS_ACCOUNT}:parameter${name}` ||
    parameter.Type !== "SecureString" ||
    !/^sk-[A-Za-z0-9_-]+$/.test(parameter.Value ?? "")
  ) {
    throw new Error("Production OpenAI parameter binding failed.");
  }
  return { ...input, OPENAI_API_KEY: parameter.Value };
}

function runMigration(input) {
  return new Promise((resolve, reject) => {
    const child = spawn(process.execPath, commands.migrate, {
      env: input,
      stdio: "inherit",
    });
    let stopped = false;
    const forward = (signal) => {
      stopped = true;
      child.kill(signal);
    };
    process.on("SIGINT", forward);
    process.on("SIGTERM", forward);
    child.once("error", reject);
    child.once("close", (code) => {
      process.off("SIGINT", forward);
      process.off("SIGTERM", forward);
      if (!stopped && code === 0) resolve();
      else
        reject(
          new Error("Production migration did not complete successfully."),
        );
    });
  });
}

async function main() {
  const mode = process.argv[2];
  const checked = await bindOpenAi(
    mode,
    productionEnvironment(mode, process.env),
  );
  const workerMode = checked.ORZELL_WORKER_MODE ?? "privacy-cleanup";
  if (mode === "worker" && !["privacy-cleanup", "full"].includes(workerMode))
    throw new Error("Invalid production worker mode.");
  if (mode === "migrate") await runMigration(checked);
  const args =
    mode === "migrate"
      ? [
          "node_modules/prisma/build/index.js",
          "db",
          "execute",
          "--schema",
          "prisma/schema.prisma",
          "--file",
          "/run/orzell/runtime-grants.sql",
        ]
      : mode === "worker" && workerMode === "privacy-cleanup"
        ? [...commands[mode], "--privacy-cleanup"]
        : commands[mode];
  process.execve(process.execPath, [process.execPath, ...args], checked);
}

if (require.main === module) {
  main().catch(() => {
    console.error(
      "ORZELL production startup, migration or secret validation failed.",
    );
    process.exitCode = 1;
  });
}

module.exports = { bindOpenAi, productionEnvironment, runMigration };
