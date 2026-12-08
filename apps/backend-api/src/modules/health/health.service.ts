import type { HealthStatus } from "./health.types";
import { HealthRepository } from "./health.repository";

export class HealthService {
  constructor(private readonly healthRepository = new HealthRepository()) {}

  async getStatus(): Promise<HealthStatus> {
    await this.healthRepository.check();

    return {
      status: "ok",
      service: "backend-api",
      timestamp: new Date().toISOString(),
    };
  }
}
