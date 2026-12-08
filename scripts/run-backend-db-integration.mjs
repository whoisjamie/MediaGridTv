import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import path from "node:path";

const rootDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const schemaName = process.env.MEDIAGRID_DB_INTEGRATION_SCHEMA ?? "mediagrid_integration";
const databaseUrl = withSchema(
  process.env.MEDIAGRID_DB_INTEGRATION_DATABASE_URL ??
    "postgresql://mediagrid:mediagrid_dev_password@localhost:5432/mediagrid?schema=public",
  schemaName,
);
let schemaCreated = false;

function run(command, args, options = {}) {
  const result = spawnSync(command, args, {
    cwd: options.cwd ?? rootDir,
    env: {
      ...process.env,
      ...options.env,
    },
    stdio: "inherit",
  });

  if (result.status !== 0) {
    throw new Error(`${command} ${args.join(" ")} failed with exit code ${result.status}.`);
  }
}

function dockerCompose(args) {
  run("docker", ["compose", ...args]);
}

function psql(statement) {
  dockerCompose([
    "exec",
    "-T",
    "postgres",
    "psql",
    "-U",
    "mediagrid",
    "-d",
    "mediagrid",
    "-v",
    "ON_ERROR_STOP=1",
    "-c",
    statement,
  ]);
}

function waitForPostgres() {
  for (let attempt = 0; attempt < 60; attempt += 1) {
    const result = spawnSync(
      "docker",
      ["compose", "exec", "-T", "postgres", "pg_isready", "-U", "mediagrid", "-d", "mediagrid"],
      {
        cwd: rootDir,
        stdio: "ignore",
      },
    );

    if (result.status === 0) {
      return;
    }

    spawnSync("sleep", ["1"], { stdio: "ignore" });
  }

  throw new Error("PostgreSQL did not become ready within 60 seconds.");
}

function quoteIdentifier(identifier) {
  if (!/^[a-z_][a-z0-9_]*$/.test(identifier)) {
    throw new Error(`Unsafe PostgreSQL schema name: ${identifier}`);
  }

  return `"${identifier}"`;
}

function withSchema(url, schema) {
  const parsed = new URL(url);
  parsed.searchParams.set("schema", schema);

  return parsed.toString();
}

try {
  if (process.env.MEDIAGRID_DB_INTEGRATION_SKIP_DOCKER !== "true") {
    dockerCompose(["up", "-d", "postgres"]);
  }

  waitForPostgres();
  psql(`DROP SCHEMA IF EXISTS ${quoteIdentifier(schemaName)} CASCADE;`);
  psql(`CREATE SCHEMA ${quoteIdentifier(schemaName)};`);
  schemaCreated = true;

  run(
    "node",
    [
      "node_modules/prisma/build/index.js",
      "migrate",
      "deploy",
      "--schema",
      "packages/database/prisma/schema.prisma",
    ],
    {
      env: {
        DATABASE_URL: databaseUrl,
      },
    },
  );

  run(
    "node",
    ["../../node_modules/vitest/vitest.mjs", "run", "--config", "vitest.integration.config.ts"],
    {
      cwd: path.join(rootDir, "apps/backend-api"),
      env: {
        DATABASE_URL: databaseUrl,
        MEDIAGRID_RUN_DB_INTEGRATION: "true",
      },
    },
  );
} finally {
  if (schemaCreated && process.env.MEDIAGRID_DB_INTEGRATION_KEEP_SCHEMA !== "true") {
    try {
      psql(`DROP SCHEMA IF EXISTS ${quoteIdentifier(schemaName)} CASCADE;`);
    } catch {
      // Keep the original test failure visible if cleanup cannot connect.
    }
  }
}
