/**
 * Konfiguration der Prisma-CLI (generate, migrate, db execute) ab Prisma 7.
 * Die CLI lädt `.env` nicht mehr selbst: lokal hier nachladen; im Container
 * und in den Tests kommt DATABASE_URL aus der Umgebung und gewinnt.
 */
import { existsSync } from "node:fs";

import { defineConfig } from "prisma/config";

if (existsSync(".env") && !process.env.DATABASE_URL) {
  try {
    process.loadEnvFile(".env");
  } catch {
    // ohne lesbare .env gilt nur die Umgebung
  }
}

export default defineConfig({
  schema: "prisma/schema.prisma",
  migrations: {
    path: "prisma/migrations",
    seed: "tsx prisma/seed.ts",
  },
  datasource: {
    // Bewusst ohne env()-Helfer: `prisma generate` braucht keine Datenbank und
    // soll auch ohne DATABASE_URL laufen (CI, Docker-Build); Befehle mit
    // Verbindung melden das Fehlen dann selbst.
    url: process.env.DATABASE_URL ?? "",
  },
});
