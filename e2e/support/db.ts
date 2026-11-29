/**
 * Direkter Zugriff auf die E2E-Datenbank — nur für Zeitabhängiges, das sich
 * über die Oberfläche nicht herstellen lässt (z. B. eine Notiz, die „vor
 * einem Tag“ geschrieben wurde, oder eine überfällige Aufgabe). Dieselbe
 * Datenbank, die scripts/e2e.mjs frisch anlegt.
 */
import pg from "pg";

export function e2eDatabaseUrl(): string {
  const base = new URL(process.env.DATABASE_URL || "postgresql://digitalbrain:digitalbrain@localhost:5433/digitalbrain");
  base.pathname = `/${process.env.E2E_DATABASE_NAME || "digitalbrain_e2e"}`;
  return base.toString();
}

export async function withDb<T>(fn: (c: pg.Client) => Promise<T>): Promise<T> {
  const c = new pg.Client({ connectionString: e2eDatabaseUrl() });
  await c.connect();
  try {
    return await fn(c);
  } finally {
    await c.end();
  }
}

/** Heutiges Datum in Berlin als JJJJ-MM-TT (Tage relativ dazu mit `offset`). */
export function berlinDay(offset = 0, now = new Date()): string {
  const parts = new Intl.DateTimeFormat("en-CA", { timeZone: "Europe/Berlin", year: "numeric", month: "2-digit", day: "2-digit" }).format(now);
  const d = new Date(`${parts}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() + offset);
  return d.toISOString().slice(0, 10);
}

/** „Mo, 30.11.“ wie in der App (ohne Jahr im laufenden Jahr). */
export function shortDay(iso: string): string {
  const d = new Date(`${iso}T12:00:00Z`);
  const wd = ["So", "Mo", "Di", "Mi", "Do", "Fr", "Sa"][d.getUTCDay()];
  const year = Number(berlinDay().slice(0, 4));
  return `${wd}, ${d.getUTCDate()}.${d.getUTCMonth() + 1}.${d.getUTCFullYear() === year ? "" : d.getUTCFullYear()}`;
}
