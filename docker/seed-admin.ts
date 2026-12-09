// Läuft beim Containerstart (docker/entrypoint.sh): INITIAL_ADMIN_EMAIL als
// Admin sicherstellen (idempotent). Seit Prisma 7 liegt der Client als
// TypeScript im Projekt — deshalb gebündelt nach dist/seed-admin.js
// (scripts/build-server.mjs), im Image gibt es kein tsx.
import { prisma } from "@/lib/prisma";

const email = process.env.INITIAL_ADMIN_EMAIL?.trim().toLowerCase();
if (!email) process.exit(0);

try {
  const user = await prisma.user.upsert({
    where: { email },
    update: { role: "ADMIN" },
    create: { email, role: "ADMIN", status: "INVITED" },
  });
  console.log(`[seed-admin] ${user.email} ist Admin.`);
} finally {
  await prisma.$disconnect();
}
