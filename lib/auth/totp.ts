/**
 * TOTP nach RFC 6238 (auf HOTP, RFC 4226) mit node:crypto — reine
 * Funktionen ohne Datenbank. Standard wie bei allen gängigen
 * Authenticator-Apps: SHA-1, 6 Stellen, 30 Sekunden.
 *
 * Schutz gegen Wiederverwendung: `verifyTotp` nimmt den zuletzt
 * angenommenen Zeitschritt entgegen und akzeptiert nur jüngere Schritte.
 * Die Sperre nach Fehlversuchen steht in lib/auth/mfa-policy.ts.
 */
import { createHmac, randomBytes, timingSafeEqual } from "node:crypto";

export type TotpAlgorithm = "sha1" | "sha256" | "sha512";

export type TotpOptions = {
  algorithm?: TotpAlgorithm;
  digits?: number;
  /** Länge eines Zeitschritts in Sekunden. */
  period?: number;
};

export const TOTP_DEFAULTS = { algorithm: "sha1", digits: 6, period: 30 } as const satisfies Required<TotpOptions>;

/** Erlaubte Abweichung in Zeitschritten (±1 = ±30 s Uhrenabweichung). */
export const TOTP_WINDOW = 1;

const B32 = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567";

export function base32Encode(buf: Uint8Array): string {
  let bits = 0;
  let value = 0;
  let out = "";
  for (const byte of buf) {
    value = (value << 8) | byte;
    bits += 8;
    while (bits >= 5) {
      out += B32[(value >>> (bits - 5)) & 31];
      bits -= 5;
    }
  }
  if (bits > 0) out += B32[(value << (5 - bits)) & 31];
  return out;
}

/** Dekodiert Base32 (Groß-/Kleinschreibung, Leerzeichen und "=" egal). */
export function base32Decode(input: string): Buffer {
  const clean = input.replace(/[\s=-]/g, "").toUpperCase();
  let bits = 0;
  let value = 0;
  const out: number[] = [];
  for (const ch of clean) {
    const idx = B32.indexOf(ch);
    if (idx < 0) throw new Error("Ungültiges Base32.");
    value = (value << 5) | idx;
    bits += 5;
    if (bits >= 8) {
      out.push((value >>> (bits - 8)) & 0xff);
      bits -= 8;
    }
  }
  return Buffer.from(out);
}

/** Neues Secret: 20 Zufallsbytes (160 Bit, Empfehlung RFC 4226), Base32. */
export function generateTotpSecret(): string {
  return base32Encode(randomBytes(20));
}

/** HOTP-Wert (RFC 4226, dynamische Kürzung) als Ziffernfolge mit führenden Nullen. */
export function hotp(key: Uint8Array, counter: number, opts: Pick<TotpOptions, "algorithm" | "digits"> = {}): string {
  const algorithm = opts.algorithm ?? TOTP_DEFAULTS.algorithm;
  const digits = opts.digits ?? TOTP_DEFAULTS.digits;
  const msg = Buffer.alloc(8);
  msg.writeBigUInt64BE(BigInt(counter));
  const mac = createHmac(algorithm, key).update(msg).digest();
  const offset = mac[mac.length - 1] & 0x0f;
  const bin = ((mac[offset] & 0x7f) << 24) | (mac[offset + 1] << 16) | (mac[offset + 2] << 8) | mac[offset + 3];
  return String(bin % 10 ** digits).padStart(digits, "0");
}

/** Zeitschritt (Zähler T) zu einem Zeitpunkt in Millisekunden. */
export function totpStep(timeMs: number, period: number = TOTP_DEFAULTS.period): number {
  return Math.floor(timeMs / 1000 / period);
}

/** TOTP-Code zu einem Zeitpunkt. */
export function totpAt(key: Uint8Array, timeMs: number, opts: TotpOptions = {}): string {
  return hotp(key, totpStep(timeMs, opts.period), opts);
}

function sameCode(a: string, b: string): boolean {
  const ba = Buffer.from(a, "utf8");
  const bb = Buffer.from(b, "utf8");
  // Längen sind hier immer gleich (geprüft vor dem Aufruf); timingSafeEqual
  // verlangt das ohnehin.
  return ba.length === bb.length && timingSafeEqual(ba, bb);
}

/** Eingabe säubern: Leerzeichen raus; nur Ziffern in der richtigen Länge gelten. */
export function normalizeTotpInput(code: string, digits: number = TOTP_DEFAULTS.digits): string | null {
  const c = code.replace(/\s+/g, "");
  return new RegExp(`^\\d{${digits}}$`).test(c) ? c : null;
}

/**
 * Prüft einen Code im Fenster ±`window` Schritte um `nowMs`.
 * Liefert den getroffenen Zeitschritt oder null. Schritte ≤ `lastUsedStep`
 * zählen nicht (Wiederverwendung). Alle Kandidaten werden in konstanter
 * Zeit verglichen, ohne frühen Abbruch.
 */
export function verifyTotp(
  key: Uint8Array,
  code: string,
  opts: TotpOptions & { nowMs?: number; window?: number; lastUsedStep?: number | null } = {},
): number | null {
  const digits = opts.digits ?? TOTP_DEFAULTS.digits;
  const input = normalizeTotpInput(code, digits);
  if (input === null) return null;
  const now = totpStep(opts.nowMs ?? Date.now(), opts.period);
  const window = opts.window ?? TOTP_WINDOW;
  let matched: number | null = null;
  for (let step = now - window; step <= now + window; step++) {
    if (step < 0) continue;
    const ok = sameCode(hotp(key, step, opts), input);
    const fresh = opts.lastUsedStep == null || step > opts.lastUsedStep;
    if (ok && fresh && matched === null) matched = step;
  }
  return matched;
}

/** otpauth-URI für den QR-Code (Key-URI-Format von Google Authenticator). */
export function otpauthUri(p: { secret: string; account: string; issuer: string }): string {
  const label = `${encodeURIComponent(p.issuer)}:${encodeURIComponent(p.account)}`;
  const q = new URLSearchParams({
    secret: p.secret,
    issuer: p.issuer,
    algorithm: "SHA1",
    digits: String(TOTP_DEFAULTS.digits),
    period: String(TOTP_DEFAULTS.period),
  });
  return `otpauth://totp/${label}?${q.toString()}`;
}

/** Secret zum Abtippen in Vierergruppen. */
export function formatSecretForDisplay(secret: string): string {
  return secret.replace(/(.{4})/g, "$1 ").trim();
}
