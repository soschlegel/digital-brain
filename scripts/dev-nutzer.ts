/**
 * Legt für die lokale Entwicklung ein Konto OHNE Admin-Rechte an, mit dem
 * sich der Skill „ansehen --als nutzer“ über den Dev-Login anmeldet
 * (.claude/skills/projekt.json, ansehen.anmeldungen.nutzer.vorbereitung).
 * Idempotent: Gibt es das Konto schon, wird es wieder zum normalen Nutzer
 * und entsperrt.
 *
 * Aufruf: node node_modules/tsx/dist/cli.mjs scripts/dev-nutzer.ts <email@example.com>
 *
 * Läuft nur, wenn der Dev-Login aktiv sein darf (ENABLE_DEV_LOGIN=true,
 * NODE_ENV nicht production), und nur für Adressen auf example.com — so kann
 * das Skript nie ein echtes Konto herabstufen.
 */
import "../lib/load-env";

import { normalizeEmail } from "../lib/auth/invite";

if (process.env.ENABLE_DEV_LOGIN !== "true" || process.env.NODE_ENV === "production") {
  console.error("[dev-nutzer] Nur für die Entwicklung: ENABLE_DEV_LOGIN=true und NODE_ENV nicht production nötig.");
  process.exit(2);
}

const email = normalizeEmail(process.argv[2]);
if (!email || !email.endsWith("@example.com")) {
  console.error("Aufruf: dev-nutzer.ts <adresse@example.com>");
  process.exit(2);
}

// Erst nach den Prüfungen: Der Prisma-Client baut beim Import die Verbindung auf.
const { prisma } = await import("../lib/prisma");
try {
  const user = await prisma.user.upsert({
    where: { email },
    update: { role: "USER", status: "ACTIVE" },
    create: { email, role: "USER", status: "ACTIVE" },
  });
  console.log(`[dev-nutzer] ${user.email} ist normaler Nutzer (ohne Admin-Rechte).`);
} catch (err) {
  console.error(err);
  process.exitCode = 1;
} finally {
  await prisma.$disconnect();
}
