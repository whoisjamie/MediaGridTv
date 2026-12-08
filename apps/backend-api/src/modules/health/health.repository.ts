export class HealthRepository {
  async check(): Promise<"ok"> {
    return "ok";
  }
}
