/**
 * Gesundheitsprüfung für Docker/Reverse-Proxy: Datenbank erreichbar und
 * DATA_DIR beschreibbar → 200, sonst 503. Ohne Anmeldung, ohne Details
 * über Fehler hinaus.
 */
import { access, constants } from "node:fs/promises";

import { dataDir, ensureDataDirs } from "@/lib/data-dir";
import { prisma } from "@/lib/prisma";

export const dynamic = "force-dynamic";

export async function GET() {
  const checks: Record<string, "ok" | "fehler"> = { db: "ok", dataDir: "ok" };
  try {
    await prisma.$queryRaw`SELECT 1`;
  } catch {
    checks.db = "fehler";
  }
  try {
    await ensureDataDirs();
    await access(dataDir(), constants.W_OK);
  } catch {
    checks.dataDir = "fehler";
  }
  const ok = Object.values(checks).every((v) => v === "ok");
  return Response.json({ status: ok ? "ok" : "fehler", ...checks }, { status: ok ? 200 : 503, headers: { "Cache-Control": "no-store" } });
}
