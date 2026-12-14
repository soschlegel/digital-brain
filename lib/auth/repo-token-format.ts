import { createHash, randomBytes } from "node:crypto";

/**
 * Format und Hash der Repo-Zugriffstokens — rein, ohne Datenbank.
 *
 * Format: dbr_<48 Zeichen base64url> (36 Zufallsbytes, 288 Bit).
 *   - "dbr_" unterscheidet sie von API-Keys ("dbk_"): Git-HTTP wählt daran den
 *     Weg, Secret-Scanner finden durchgesickerte Tokens.
 *   - Zur Anzeige dient der Anfang `dbr_` + 8 Zeichen. Die übrigen 40 Zeichen
 *     (240 Bit) bleiben geheim — mehr als ein API-Key an Geheimnis trägt.
 *
 * Nachgeschlagen wird über den SHA-256 des ganzen Tokens (eindeutiger Index).
 * Bei so viel Zufall gibt es kein Wörterbuch; ein langsamer KDF kostete bei
 * jedem Git-Aufruf Zeit. Der Vergleich ist die Datenbanksuche selbst — es
 * gibt keinen öffentlichen Teil, über den man Zeilen gezielt abfragen könnte.
 */
export const REPO_TOKEN_PREFIX = "dbr_";

const RANDOM_BYTES = 36;
const PREFIX_SHOWN = 8;
const TOKEN_PATTERN = /^dbr_[A-Za-z0-9_-]{48}$/;

export type GeneratedRepoToken = {
  /** Vollständiges Token — wird genau einmal angezeigt, nie gespeichert. */
  secret: string;
  prefix: string;
  hash: string;
};

/** Sieht der Wert nach einem Repo-Token aus (nur das Präfix)? Entscheidet den Weg in Git-HTTP. */
export function looksLikeRepoToken(value: string): boolean {
  return value.startsWith(REPO_TOKEN_PREFIX);
}

/** Hat der Wert genau das Format eines Repo-Tokens? Alles andere ist ohne Datenbank „unbekannt“. */
export function isRepoTokenFormat(value: string): boolean {
  return TOKEN_PATTERN.test(value);
}

export function hashRepoToken(secret: string): string {
  return createHash("sha256").update(secret, "utf8").digest("hex");
}

export function generateRepoToken(): GeneratedRepoToken {
  const secret = `${REPO_TOKEN_PREFIX}${randomBytes(RANDOM_BYTES).toString("base64url")}`;
  return { secret, prefix: secret.slice(0, REPO_TOKEN_PREFIX.length + PREFIX_SHOWN), hash: hashRepoToken(secret) };
}

/** Wählbare Gültigkeit in Tagen (Pflicht, höchstens ein Jahr). */
export const REPO_TOKEN_DAYS = [1, 7, 30, 90, 365] as const;
export type RepoTokenDays = (typeof REPO_TOKEN_DAYS)[number];
export const REPO_TOKEN_DEFAULT_DAYS: RepoTokenDays = 30;

/** Höchstzahl aktiver (nicht abgelaufener, nicht widerrufener) Tokens je Person und Repo. */
export const REPO_TOKEN_MAX_ACTIVE = 20;

/** Zustand zur Anzeige. */
export type RepoTokenState = "active" | "expired" | "revoked";

export function repoTokenState(t: { revokedAt: Date | null; expiresAt: Date }, now = new Date()): RepoTokenState {
  if (t.revokedAt) return "revoked";
  if (t.expiresAt.getTime() <= now.getTime()) return "expired";
  return "active";
}
