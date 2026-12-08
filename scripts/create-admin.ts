import bcrypt from "bcryptjs";
import { createPrismaClient } from "@mediagrid/database";
import { readOptionalEnv, readRequiredEnv } from "@mediagrid/configuration";

const databaseUrl = readRequiredEnv("DATABASE_URL");
const email = normalizeEmail(readRequiredEnv("ADMIN_EMAIL"));
const username = normalizeUsername(readRequiredEnv("ADMIN_USERNAME"));
const password = readRequiredEnv("ADMIN_PASSWORD");
const replacePassword = readOptionalEnv("ADMIN_REPLACE_PASSWORD", "false") === "true";

if (password.length < 12) {
  throw new Error("ADMIN_PASSWORD must be at least 12 characters long.");
}

const prisma = createPrismaClient(databaseUrl);

try {
  const passwordHash = await bcrypt.hash(password, 12);
  const existingAdmin = await prisma.adminUser.findFirst({
    where: {
      OR: [{ email }, { username }],
    },
    select: {
      id: true,
      email: true,
      username: true,
      isActive: true,
    },
  });

  if (existingAdmin) {
    if (!replacePassword) {
      console.info("Admin already exists; set ADMIN_REPLACE_PASSWORD=true to rotate the password.");
      console.info({
        id: existingAdmin.id,
        email: existingAdmin.email,
        username: existingAdmin.username,
        isActive: existingAdmin.isActive,
      });
      process.exit(0);
    }

    const admin = await prisma.adminUser.update({
      where: { id: existingAdmin.id },
      data: {
        email,
        username,
        passwordHash,
        role: "SUPER_ADMIN",
        isActive: true,
      },
      select: {
        id: true,
        email: true,
        username: true,
      },
    });
    // Break-glass rotation: any session opened with the old password must die with it.
    const revokedSessions = await prisma.adminSession.updateMany({
      where: {
        adminUserId: admin.id,
        revokedAt: null,
      },
      data: {
        revokedAt: new Date(),
      },
    });
    await prisma.auditLog.create({
      data: {
        adminUserId: admin.id,
        action: "ADMIN_BOOTSTRAP_PASSWORD_ROTATED",
        entityType: "AdminUser",
        entityId: admin.id,
        afterData: {
          sessionsRevoked: revokedSessions.count,
        },
      },
    });

    console.info(
      {
        id: admin.id,
        email: admin.email,
        username: admin.username,
        sessionsRevoked: revokedSessions.count,
      },
      "Admin updated.",
    );
    process.exit(0);
  }

  const admin = await prisma.adminUser.create({
    data: {
      email,
      username,
      passwordHash,
      role: "SUPER_ADMIN",
      isActive: true,
    },
    select: {
      id: true,
      email: true,
      username: true,
    },
  });
  await prisma.auditLog.create({
    data: {
      adminUserId: admin.id,
      action: "ADMIN_BOOTSTRAP_CREATED",
      entityType: "AdminUser",
      entityId: admin.id,
    },
  });

  console.info({ id: admin.id, email: admin.email, username: admin.username }, "Admin created.");
} finally {
  await prisma.$disconnect();
}

function normalizeEmail(value: string): string {
  return value.trim().toLowerCase();
}

function normalizeUsername(value: string): string {
  const username = value.trim();

  if (!username) {
    throw new Error("ADMIN_USERNAME cannot be empty.");
  }

  return username;
}
