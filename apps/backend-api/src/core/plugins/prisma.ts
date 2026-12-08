import { createPrismaClient, type PrismaClient } from "@mediagrid/database";
import type { FastifyInstance } from "fastify";

declare module "fastify" {
  interface FastifyInstance {
    prisma?: PrismaClient;
  }
}

export async function registerPrisma(app: FastifyInstance, databaseUrl: string): Promise<void> {
  const prisma = createPrismaClient(databaseUrl);
  app.decorate("prisma", prisma);
  app.addHook("onClose", async () => {
    await prisma.$disconnect();
  });
}
