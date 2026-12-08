import Redis from "ioredis";
import type { FastifyInstance } from "fastify";

declare module "fastify" {
  interface FastifyInstance {
    redis?: Redis;
  }
}

export async function registerRedis(app: FastifyInstance, redisUrl: string): Promise<void> {
  const redis = new Redis(redisUrl, {
    lazyConnect: true,
    maxRetriesPerRequest: 3,
  });

  app.decorate("redis", redis);
  app.addHook("onClose", async () => {
    await redis.quit();
  });
}
