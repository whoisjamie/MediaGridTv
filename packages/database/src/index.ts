import { Prisma, PrismaClient } from "@prisma/client";

export { Prisma, PrismaClient };

export const databasePackageName = "@mediagrid/database";

export function createPrismaClient(databaseUrl: string): PrismaClient {
  return new PrismaClient({
    datasources: {
      db: {
        url: databaseUrl,
      },
    },
  });
}
