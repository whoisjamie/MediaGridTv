import { readApiEnv } from "./core/config/env";
import { buildApp } from "./app";

const env = readApiEnv();
const app = await buildApp();

const shutdown = async (signal: string) => {
  app.log.info({ signal }, "Shutting down backend API");
  await app.close();
  process.exit(0);
};

process.on("SIGINT", () => void shutdown("SIGINT"));
process.on("SIGTERM", () => void shutdown("SIGTERM"));

await app.listen({ host: env.host, port: env.port });
