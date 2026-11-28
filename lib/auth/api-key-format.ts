import { createHash, randomBytes, timingSafeEqual } from "node:crypto";

/**
 * Format und Hash der API-Keys — rein, ohne Datenbank.
 *
 * Format: dbk_<12 Hex>_<43 Zeichen base64url>
 *   - "dbk_" macht durchgesickerte Schlüssel per Secret-Scanner auffindbar.
 *   - Die 12 Hex-Zeichen sind die öffentliche Kennung (gespeichert als
 *     `prefix` samt "dbk_"), dienen zum Nachschlagen und erscheinen in Listen.
 *   - Der Rest sind 32 Zufallsbytes (256 Bit) — das Geheimnis.
 *
 * Hash: SHA-256 über den vollständigen Schlüssel. Bei 256 Bit Zufall gibt es
 * kein Wörterbuch; ein langsamer KDF kostete bei JEDEM MCP-/Git-Aufruf
 * spürbar Zeit. Verglichen wird in konstanter Zeit.
 */
export const KEY_PREFIX = "dbk_";

const KEY_PATTERN = /^dbk_([0-9a-f]{12})_([A-Za-z0-9_-]{43})$/;

export type GeneratedKey = {
  /** Vollständiger Schlüssel — wird genau einmal angezeigt, nie gespeichert. */
  secret: string;
  prefix: string;
  hash: string;
};

export function hashKey(secret: string): string {
  return createHash("sha256").update(secret, "utf8").digest("hex");
}

/** Prüft das Format und liefert die öffentliche Kennung (oder null). */
export function keyPrefixOf(secret: string): string | null {
  const m = KEY_PATTERN.exec(secret.trim());
  return m ? `${KEY_PREFIX}${m[1]}` : null;
}

export function generateKey(): GeneratedKey {
  const id = randomBytes(6).toString("hex");
  const secret = `${KEY_PREFIX}${id}_${randomBytes(32).toString("base64url")}`;
  return { secret, prefix: `${KEY_PREFIX}${id}`, hash: hashKey(secret) };
}

export function keyMatches(secret: string, storedHash: string): boolean {
  const a = Buffer.from(hashKey(secret.trim()), "hex");
  const b = Buffer.from(storedHash, "hex");
  return a.length === b.length && timingSafeEqual(a, b);
}

/** Ist der Key zum Zeitpunkt `now` benutzbar (nicht widerrufen, nicht abgelaufen)? */
export function keyUsable(key: { revokedAt: Date | null; expiresAt: Date | null }, now = new Date()): boolean {
  if (key.revokedAt) return false;
  if (key.expiresAt && key.expiresAt.getTime() <= now.getTime()) return false;
  return true;
}
