/**
 * Öffentliche Teilen-Links: Token, Passwort, Zugangs-Cookie, Gültigkeit —
 * rein (nur node:crypto), direkt testbar (tests/shares/token.test.ts).
 *
 * Token: 32 Zufallsbytes (256 Bit) aus `randomBytes`, base64url → genau 43
 * Zeichen. Gesucht wird über SHA-256 (hex, eindeutiger Index); zusätzlich
 * liegt eine verschlüsselte Kopie nur für die Anzeige beim Ersteller in der
 * Datenbank (lib/shares/service.ts, `tokenSealed`), nie der Klartext. Ein langsamer KDF ist bei 256 Bit Zufall unnötig, ein
 * Vergleich in konstanter Zeit auch: Der Hash ist der Suchschlüssel, nicht
 * das Verglichene.
 *
 * Passwort (optional, vom Ersteller gewählt — also wörterbuchfähig): scrypt
 * (N=2^15, r=8, p=1) mit 16 Byte Salt, Vergleich in konstanter Zeit. Keine
 * neue Abhängigkeit.
 *
 * Zugangs-Cookie nach richtigem Passwort: `v1.<shareId>.<ablauf>.<hmac>` mit
 * einem eigenen, per HKDF aus AUTH_SECRET abgeleiteten Schlüssel. In die
 * Signatur gehen Share-Id, Ablauf UND der gespeicherte Passwort-Hash ein —
 * das Cookie gilt nur für genau diesen Link; der Pfad `/s/<token>` sorgt
 * zusätzlich dafür, dass der Browser es nur dorthin schickt.
 */
import { createHash, createHmac, hkdfSync, randomBytes, scrypt, timingSafeEqual } from "node:crypto";

export const SHARE_TOKEN_BYTES = 32;
/** base64url von 32 Bytes ohne Auffüllung: 43 Zeichen. */
const TOKEN_RE = /^[A-Za-z0-9_-]{43}$/;

/** Mindest- und Höchstlänge eines Passworts beim Anlegen. */
export const SHARE_PASSWORD_MIN = 8;
export const SHARE_PASSWORD_MAX = 200;

/** Lebensdauer des Zugangs-Cookies nach richtigem Passwort. */
export const SHARE_ACCESS_TTL_MS = 2 * 60 * 60_000;
export const SHARE_ACCESS_COOKIE = "db_share_access";

export function generateShareToken(): string {
  return randomBytes(SHARE_TOKEN_BYTES).toString("base64url");
}

/** Hat der Text die Form eines Tokens? (Alles andere: sofort „nicht gefunden“, ohne Datenbank.) */
export function isShareToken(value: unknown): value is string {
  return typeof value === "string" && TOKEN_RE.test(value);
}

export function hashShareToken(token: string): string {
  return createHash("sha256").update(token, "utf8").digest("hex");
}

// ── Passwort ───────────────────────────────────────────────────────────────

const SCRYPT = { N: 1 << 15, r: 8, p: 1, keylen: 32, maxmem: 64 * 1024 * 1024 } as const;

function scryptAsync(password: string, salt: Buffer, n: number = SCRYPT.N): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    scrypt(password.normalize("NFC"), salt, SCRYPT.keylen, { N: n, r: SCRYPT.r, p: SCRYPT.p, maxmem: SCRYPT.maxmem }, (err, key) => (err ? reject(err) : resolve(key)));
  });
}

/** `scrypt$<N>$<salt b64url>$<hash b64url>` */
export async function hashSharePassword(password: string): Promise<string> {
  const salt = randomBytes(16);
  const key = await scryptAsync(password, salt);
  return `scrypt$${SCRYPT.N}$${salt.toString("base64url")}$${key.toString("base64url")}`;
}

export async function verifySharePassword(password: string, stored: string): Promise<boolean> {
  const parts = stored.split("$");
  if (parts.length !== 4 || parts[0] !== "scrypt") return false;
  const n = Number(parts[1]);
  if (!Number.isInteger(n) || n < 1024 || n > 1 << 20) return false;
  const salt = Buffer.from(parts[2], "base64url");
  const expected = Buffer.from(parts[3], "base64url");
  if (salt.length < 8 || expected.length !== SCRYPT.keylen) return false;
  const actual = await scryptAsync(password, salt, n);
  return timingSafeEqual(actual, expected);
}

/**
 * Gleich teure Rechnung ohne Ergebnis — für unbekannte Links und Links ohne
 * Passwort, damit die Antwortzeit nicht verrät, ob es einen passwortgeschützten
 * Link gibt.
 */
export async function burnSharePasswordTime(password: string): Promise<void> {
  await scryptAsync(password, Buffer.alloc(16));
}

// ── Zugangs-Cookie ─────────────────────────────────────────────────────────

let cookieKey: { secret: string; key: Buffer } | null = null;

function accessKey(secret = process.env.AUTH_SECRET): Buffer {
  if (!secret || secret.length < 16) throw new Error("AUTH_SECRET fehlt oder ist zu kurz.");
  if (cookieKey?.secret !== secret) {
    cookieKey = { secret, key: Buffer.from(hkdfSync("sha256", secret, "digital-brain/public-share", "v1:share-access", 32)) };
  }
  return cookieKey.key;
}

function accessSignature(shareId: string, expires: number, passwordHash: string, secret?: string): string {
  return createHmac("sha256", accessKey(secret)).update(`v1\0${shareId}\0${expires}\0${passwordHash}`).digest("base64url");
}

/** Cookie-Wert für einen Link (nach richtigem Passwort). */
export function signShareAccess(shareId: string, passwordHash: string, now = Date.now(), secret?: string): string {
  const expires = now + SHARE_ACCESS_TTL_MS;
  return `v1.${shareId}.${expires}.${accessSignature(shareId, expires, passwordHash, secret)}`;
}

/** Gilt der Cookie-Wert für genau diesen Link (Id und Passwort-Hash) und ist er nicht abgelaufen? */
export function verifyShareAccess(value: string | undefined | null, share: { id: string; passwordHash: string }, now = Date.now(), secret?: string): boolean {
  if (!value || value.length > 300) return false;
  const parts = value.split(".");
  if (parts.length !== 4 || parts[0] !== "v1" || parts[1] !== share.id) return false;
  const expires = Number(parts[2]);
  if (!Number.isSafeInteger(expires) || expires <= now || expires > now + SHARE_ACCESS_TTL_MS + 60_000) return false;
  const expected = Buffer.from(accessSignature(share.id, expires, share.passwordHash, secret));
  const actual = Buffer.from(parts[3]);
  return actual.length === expected.length && timingSafeEqual(actual, expected);
}

// ── Vorschau-Ticket ────────────────────────────────────────────────────────

/** So lange gilt ein Ticket — es wird sofort über eine Weiterleitung eingelöst. */
export const SHARE_PREVIEW_TTL_MS = 60_000;

function previewSignature(shareId: string, fileId: string, expires: number): string {
  // Eigener Vorsatz: ein Zugangs-Cookie ist kein Ticket und umgekehrt.
  return createHmac("sha256", accessKey()).update(`preview-v1\0${shareId}\0${fileId}\0${expires}`).digest("base64url");
}

/**
 * Kurzlebige Adresse der HTML-Vorschau eines Teilen-Links: `v1.<shareId>.<dateiId>.<ablauf>.<hmac>`.
 * Nicht vertrauenswürdiges HTML kann seine eigene Adresse lesen; stünde dort das
 * Token, hätte es damit den ganzen Link. Das Ticket öffnet nur diese eine Datei
 * — die das HTML ohnehin selbst ist.
 */
export function signSharePreview(shareId: string, fileId: string, now = Date.now()): string {
  const expires = now + SHARE_PREVIEW_TTL_MS;
  return `v1.${shareId}.${fileId}.${expires}.${previewSignature(shareId, fileId, expires)}`;
}

/** Freigabe und Datei eines echten, nicht abgelaufenen Tickets — sonst null (ohne Datenbank). */
export function readSharePreview(ticket: string, now = Date.now()): { shareId: string; fileId: string } | null {
  if (ticket.length > 400) return null;
  const parts = ticket.split(".");
  if (parts.length !== 5 || parts[0] !== "v1") return null;
  const [, shareId, fileId, until, signature] = parts;
  const expires = Number(until);
  if (!Number.isSafeInteger(expires) || expires <= now) return null;
  const expected = Buffer.from(previewSignature(shareId, fileId, expires));
  const actual = Buffer.from(signature);
  return actual.length === expected.length && timingSafeEqual(actual, expected) ? { shareId, fileId } : null;
}

// ── Gültigkeit ─────────────────────────────────────────────────────────────

/** Auswahl beim Anlegen; Vorgabe 7 Tage. */
export const SHARE_VALIDITY = ["1", "7", "30", "date", "never"] as const;
export type ShareValidity = (typeof SHARE_VALIDITY)[number];
/** Ein festes Datum höchstens so weit in der Zukunft. */
export const SHARE_DATE_MAX_DAYS = 366;

const DAY = 24 * 60 * 60_000;

/**
 * Ablaufzeitpunkt aus der Auswahl; `date` als `JJJJ-MM-TT` gilt bis zum Ende
 * dieses Tages (Europe/Berlin wäre genauer — UTC-Tagesende ist ein Puffer von
 * höchstens zwei Stunden und bewusst großzügig). `null` = unbegrenzt.
 */
export function shareExpiry(validity: ShareValidity, date: string | undefined, now = new Date()): Date | null | "invalid" {
  if (validity === "never") return null;
  if (validity !== "date") return new Date(now.getTime() + Number(validity) * DAY);
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(date ?? "");
  if (!m) return "invalid";
  const end = new Date(Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3]), 23, 59, 59));
  if (Number.isNaN(end.getTime()) || end.toISOString().slice(0, 10) !== `${m[1]}-${m[2]}-${m[3]}`) return "invalid";
  if (end.getTime() <= now.getTime() || end.getTime() > now.getTime() + SHARE_DATE_MAX_DAYS * DAY) return "invalid";
  return end;
}

/** Ist der Link zum Zeitpunkt `now` noch offen (nicht widerrufen, nicht abgelaufen)? */
export function shareOpen(share: { revokedAt: Date | null; expiresAt: Date | null }, now = new Date()): boolean {
  if (share.revokedAt) return false;
  return !share.expiresAt || share.expiresAt.getTime() > now.getTime();
}
