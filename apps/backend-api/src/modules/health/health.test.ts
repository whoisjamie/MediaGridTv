import { describe, expect, it } from "vitest";
import { buildApp } from "../../app";

describe("health routes", () => {
  it("returns API health", async () => {
    const app = await buildApp({ enableInfrastructure: false });
    const response = await app.inject({ method: "GET", url: "/health" });
    await app.close();

    expect(response.statusCode).toBe(200);
    expect(response.json()).toMatchObject({
      data: {
        status: "ok",
        service: "backend-api",
      },
    });
  });
});
