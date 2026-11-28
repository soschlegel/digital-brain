/**
 * Regeln der MFA als reine Funktionen (ohne Datenbank, gut testbar):
 * Sitzungszustand, Sperre nach Fehlversuchen, Wiederherstellungscodes.
 */
import { createHash, randomInt } from "node:crypto";

// ---------------------------------------------------------------------------
// Sitzungszustand
// ---------------------------------------------------------------------------

/**
 * - "ok": vollwertige Sitzung
 * - "verify": MFA ist eingerichtet, in dieser Sitzung aber noch nicht bestätigt
 * - "setup": MFA ist Pflicht, der Nutzer hat sie noch nicht eingerichtet
 */
export type SessionGate = "ok" | "verify" | "setup";

/**
 * Eine Sitzung ist vollwertig, wenn sie den zweiten Faktor NACH dem
 * Einrichten bestätigt hat. Der Vergleich mit `totpEnabledAt` sorgt dafür,
 * dass beim (Neu-)Einrichten alle anderen Sitzungen erneut fragen.
 */
export function sessionGate(p: { mfaVerifiedAt: Date | null; totpEnabledAt: Date | null; mfaRequired: boolean }): SessionGate {
  if (p.totpEnabledAt) {
    return p.mfaVerifiedAt && p.mfaVerifiedAt.getTime() >= p.totpEnabledAt.getTime() ? "ok" : "verify";
  }
  return p.mfaRequired ? "setup" : "ok";
}

// ---------------------------------------------------------------------------
// Sperre nach Fehlversuchen
// ---------------------------------------------------------------------------

/** So viele Fehlversuche in Folge sind frei, danach wird gesperrt. */
export const MFA_FREE_ATTEMPTS = 5;
const LOCK_BASE_SECONDS = 30;
const LOCK_MAX_SECONDS = 60 * 60;

/**
 * Sperrdauer in Sekunden nach `failures` Fehlversuchen in Folge, sonst 0.
 * Ab dem 5. Fehlversuch 30 s, danach je Fehlversuch doppelt so lang, höchstens
 * eine Stunde. Ein Erfolg setzt den Zähler zurück.
 */
export function lockSecondsAfter(failures: number): number {
  if (failures < MFA_FREE_ATTEMPTS) return 0;
  const exp = Math.min(failures - MFA_FREE_ATTEMPTS, 20);
  return Math.min(LOCK_BASE_SECONDS * 2 ** exp, LOCK_MAX_SECONDS);
}

// ---------------------------------------------------------------------------
// Wiederherstellungscodes
// ---------------------------------------------------------------------------

export const RECOVERY_CODE_COUNT = 10;
/** Ohne leicht verwechselbare Zeichen (0/o, 1/l/i). 31 Zeichen, 10 Stellen ≈ 49 Bit. */
const RC_ALPHABET = "abcdefghjkmnpqrstuvwxyz23456789";
const RC_LENGTH = 10;

/** Ein Code im Format "abcde-fghjk". */
export function generateRecoveryCode(): string {
  let s = "";
  for (let i = 0; i < RC_LENGTH; i++) s += RC_ALPHABET[randomInt(RC_ALPHABET.length)];
  return `${s.slice(0, 5)}-${s.slice(5)}`;
}

export function generateRecoveryCodes(count = RECOVERY_CODE_COUNT): string[] {
  const set = new Set<string>();
  while (set.size < count) set.add(generateRecoveryCode());
  return [...set];
}

/** Eingabe vereinheitlichen: klein, ohne Leerzeichen und Bindestriche. null = kann kein Code sein. */
export function normalizeRecoveryCode(input: string): string | null {
  const c = input.toLowerCase().replace(/[\s-]/g, "");
  if (c.length !== RC_LENGTH) return null;
  for (const ch of c) if (!RC_ALPHABET.includes(ch)) return null;
  return c;
}

/**
 * SHA-256 des normalisierten Codes. Ohne Salt/KDF vertretbar: die Codes sind
 * zufällig mit ~49 Bit, nicht vom Menschen gewählt.
 */
export function hashRecoveryCode(normalized: string): string {
  return createHash("sha256").update(`recovery:${normalized}`).digest("hex");
}
