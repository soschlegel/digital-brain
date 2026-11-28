/**
 * Seed für die lokale Entwicklung: legt den ersten Admin aus
 * INITIAL_ADMIN_EMAIL an bzw. macht ihn zum Admin (idempotent).
 * Im Container übernimmt das docker/seed-admin.mjs (gleiche Logik, ohne tsx).
 */
import "../lib/load-env";

import { PrismaClient } from "@prisma/client";

import { normalizeEmail } from "../lib/auth/invite";

const prisma = new PrismaClient();

async function main() {
  const email = normalizeEmail(process.env.INITIAL_ADMIN_EMAIL);
  if (!email) {
    console.log("[seed] INITIAL_ADMIN_EMAIL nicht gesetzt — nichts zu tun.");
    return;
  }
  const user = await prisma.user.upsert({
    where: { email },
    update: { role: "ADMIN" },
    create: { email, role: "ADMIN", status: "INVITED" },
  });
  console.log(`[seed] ${user.email} ist Admin.`);
}

main()
  .catch((err) => {
    console.error(err);
    process.exitCode = 1;
  })
  .finally(() => prisma.$disconnect());
