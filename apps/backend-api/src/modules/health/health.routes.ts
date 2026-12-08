import type { FastifyInstance } from "fastify";
import { canReadHealth } from "./health.policy";
import { healthSchemas } from "./health.schemas";
import { HealthService } from "./health.service";

export async function registerHealthRoutes(app: FastifyInstance): Promise<void> {
  const healthService = new HealthService();

  app.get("/health", { schema: healthSchemas }, async () => {
    canReadHealth();
    return { data: await healthService.getStatus() };
  });
}
