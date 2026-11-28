/**
 * Kleine Verschlüsselung für Geheimnisse in der Datenbank (TOTP-Secrets,
 * später Zugriffstoken der Git-Spiegel).
 *
 *   sealSecret(plaintext, purpose)  → "v1.<base64url>"
 *   openSecret(sealed, purpose)     → plaintext
 *
 * - AES-256-GCM (authentifiziert): verändertes Chiffrat, falscher Zweck oder
 *   anderes AUTH_SECRET → `SecretBoxError`, nie stiller Unsinn.
 * - Schlüssel je Zweck per HKDF-SHA256 aus `AUTH_SECRET` (Info enthält
 *   Version und Zweck). Ein Chiffrat für "mfa.totp" lässt sich deshalb nicht
 *   als "git.token" öffnen; der Zweck geht zusätzlich als AAD ein.
 * - Format: `v1.` + base64url(IV 12 Byte ‖ Tag 16 Byte ‖ Chiffrat). Das
 *   Versionspräfix erlaubt später einen Wechsel von Verfahren oder Schlüssel,
 *   ohne alte Werte unlesbar zu machen.
 *
 * Wichtig für den Betrieb: Wer `AUTH_SECRET` ändert, macht alle so
 * gespeicherten Geheimnisse unlesbar (MFA muss dann neu eingerichtet,
 * Spiegel-Token neu eingetragen werden).
 */
import { createCipheriv, createDecipheriv, hkdfSync, randomBytes } from "node:crypto";

const VERSION = "v1";
const IV_BYTES = 12;
const TAG_BYTES = 16;
const HKDF_SALT = "digital-brain/secret-box";
const PURPOSE_RE = /^[a-z0-9]+(?:[.-][a-z0-9]+)*$/;

export class SecretBoxError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "SecretBoxError";
  }
}

export type SecretBoxOptions = {
  /** Nur für Tests: anderes Grundgeheimnis als process.env.AUTH_SECRET. */
  masterSecret?: string;
};

const keyCache = new Map<string, Buffer>();

function masterSecret(opts?: SecretBoxOptions): string {
  const s = opts?.masterSecret ?? process.env.AUTH_SECRET;
  if (!s || s.length < 16) throw new SecretBoxError("AUTH_SECRET fehlt oder ist zu kurz (mindestens 16 Zeichen).");
  return s;
}

function deriveKey(purpose: string, opts?: SecretBoxOptions): Buffer {
  if (!PURPOSE_RE.test(purpose)) throw new SecretBoxError(`Ungültiger Zweck: ${purpose}`);
  const secret = masterSecret(opts);
  const cacheKey = `${VERSION}\0${purpose}\0${secret}`;
  let key = keyCache.get(cacheKey);
  if (!key) {
    key = Buffer.from(hkdfSync("sha256", secret, HKDF_SALT, `${VERSION}:${purpose}`, 32));
    keyCache.set(cacheKey, key);
  }
  return key;
}

/** Verschlüsselt `plaintext` für den Zweck `purpose` (z. B. "mfa.totp", "git.token"). */
export function sealSecret(plaintext: string, purpose: string, opts?: SecretBoxOptions): string {
  const key = deriveKey(purpose, opts);
  const iv = randomBytes(IV_BYTES);
  const cipher = createCipheriv("aes-256-gcm", key, iv);
  cipher.setAAD(Buffer.from(purpose, "utf8"));
  const enc = Buffer.concat([cipher.update(plaintext, "utf8"), cipher.final()]);
  const tag = cipher.getAuthTag();
  return `${VERSION}.${Buffer.concat([iv, tag, enc]).toString("base64url")}`;
}

/** Entschlüsselt ein Ergebnis von `sealSecret`; wirft `SecretBoxError` bei jedem Fehler. */
export function openSecret(sealed: string, purpose: string, opts?: SecretBoxOptions): string {
  const dot = sealed.indexOf(".");
  const version = dot > 0 ? sealed.slice(0, dot) : "";
  if (version !== VERSION) throw new SecretBoxError("Unbekanntes Format des verschlüsselten Werts.");
  const raw = Buffer.from(sealed.slice(dot + 1), "base64url");
  if (raw.length < IV_BYTES + TAG_BYTES) throw new SecretBoxError("Verschlüsselter Wert ist zu kurz.");
  const key = deriveKey(purpose, opts);
  const iv = raw.subarray(0, IV_BYTES);
  const tag = raw.subarray(IV_BYTES, IV_BYTES + TAG_BYTES);
  const enc = raw.subarray(IV_BYTES + TAG_BYTES);
  try {
    const decipher = createDecipheriv("aes-256-gcm", key, iv, { authTagLength: TAG_BYTES });
    decipher.setAAD(Buffer.from(purpose, "utf8"));
    decipher.setAuthTag(tag);
    return Buffer.concat([decipher.update(enc), decipher.final()]).toString("utf8");
  } catch {
    // Keine Details: Ursache ist Manipulation, falscher Zweck oder falsches AUTH_SECRET.
    throw new SecretBoxError("Verschlüsselter Wert lässt sich nicht öffnen.");
  }
}
