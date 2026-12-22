/**
 * MFA (TOTP) mit Datenbank: Einrichten, Abfrage nach der Anmeldung,
 * Wiederherstellungscodes, Abschalten, Admin-Funktionen.
 *
 * - Das Secret liegt nur verschlüsselt in `User.totpSecretEnc`
 *   (lib/crypto/secret-box.ts, Zweck "mfa.totp"). Ist `totpEnabledAt` leer,
 *   ist die Einrichtung offen (Secret erzeugt, noch nicht bestätigt).
 * - Jeder Code wird höchstens einmal angenommen (`totpLastStep`, atomar per
 *   bedingtem Update); Wiederherstellungscodes sind nur gehasht gespeichert.
 * - Fehlversuche zählen in der Datenbank (`mfaFailedAttempts`), ab dem
 *   fünften wird mit wachsender Wartezeit gesperrt (`mfaLockedUntil`).
 *   Gezählt wird vor der Prüfung (`reserveAttempt`), damit gleichzeitige
 *   Anfragen nicht mehr Codes ausprobieren als erlaubt.
 * - Ins AuditLog kommen nur Ereignisse, nie Secrets oder Codes.
 * - Gilt nicht für API-Keys: die prüfen nur lib/auth/api-keys.ts.
 */
import QRCode from "qrcode";

import { canAdministrate, type Actor } from "@/lib/access";
import { audit } from "@/lib/audit";
import { openSecret, sealSecret } from "@/lib/crypto/secret-box";
import { AccessDeniedError, AppError, NotFoundError, ValidationError } from "@/lib/errors";
import { prisma } from "@/lib/prisma";
import { checkRate, releaseRate } from "@/lib/rate-limit";

import { generateRecoveryCodes, hashRecoveryCode, lockSecondsAfter, normalizeRecoveryCode } from "./mfa-policy";
import { isMfaRequired, MFA_REQUIRED_KEY } from "./mfa-settings";
import { base32Decode, formatSecretForDisplay, generateTotpSecret, otpauthUri, verifyTotp } from "./totp";

export const TOTP_SECRET_PURPOSE = "mfa.totp";
export const TOTP_ISSUER = "Digital Brain";

/** Zu viele Fehlversuche: vorübergehend gesperrt. */
export class MfaLockedError extends AppError {
  constructor(readonly retryAfterSeconds: number) {
    super(`Zu viele Fehlversuche. Bitte in ${formatWait(retryAfterSeconds)} erneut versuchen.`, 429);
  }
}

function formatWait(seconds: number): string {
  return seconds < 90 ? `${seconds} Sekunden` : `${Math.ceil(seconds / 60)} Minuten`;
}

/** Wer den zweiten Faktor gerade prüft: Nutzer und (optional) die zu bestätigende Sitzung. */
type Who = { actor: Actor; sessionId?: string };

function requireWebActor(actor: Actor) {
  if (actor.kind !== "session") throw new AccessDeniedError("Nur über die Web-Oberfläche möglich.");
}

async function loadMfaUser(userId: string) {
  const user = await prisma.user.findUnique({
    where: { id: userId },
    select: { id: true, email: true, totpSecretEnc: true, totpEnabledAt: true, totpLastStep: true, mfaFailedAttempts: true, mfaLockedUntil: true },
  });
  if (!user) throw new NotFoundError("Nutzer nicht gefunden.");
  return user;
}

type MfaUser = Awaited<ReturnType<typeof loadMfaUser>>;

/** Ein vor der Prüfung gezählter Versuch: Nummer in Folge und die Sperre, die er gesetzt hat. */
type Attempt = { failures: number; lockSeconds: number };

/** So oft wird ein von gleichzeitigen Anfragen verdrängtes Zählen wiederholt. */
const RESERVE_TRIES = 12;

/**
 * Zählt einen Versuch, BEVOR ein Code geprüft wird — erst als Fehlversuch;
 * ein Erfolg setzt den Zähler danach zurück. Grund: Wer erst nach der
 * Prüfung zählt, lässt gleichzeitige Anfragen alle an der Sperre vorbei (jede
 * liest „nicht gesperrt“, bevor die erste ihren Fehlversuch schreibt).
 *
 * 1. Im Speicher (`checkRate("mfa")`, synchron, kein await zwischen Prüfen
 *    und Zählen): billige Grenze gegen Schwälle.
 * 2. In der Datenbank per Vergleichen-und-Setzen: Der Zähler steigt nur, wenn
 *    er noch den gelesenen Stand hat und keine Sperre läuft; erreicht er die
 *    Grenze, setzt derselbe Schreibvorgang gleich die Sperre. So bekommt auch
 *    bei beliebig vielen gleichzeitigen Anfragen jede eine eigene
 *    Versuchsnummer, und nach der fünften ist gesperrt.
 *
 * Wird nichts geprüft (gesperrt), gibt der Versuch seine Zählung im Speicher
 * zurück; die Sperre der Datenbank greift ohnehin.
 */
async function reserveAttempt(who: Who): Promise<Attempt> {
  const userId = who.actor.userId;
  const rate = checkRate("mfa", userId);
  if (!rate.ok) throw new MfaLockedError(rate.retryAfter);
  try {
    for (let i = 0; i < RESERVE_TRIES; i++) {
      const u = await prisma.user.findUnique({ where: { id: userId }, select: { mfaFailedAttempts: true, mfaLockedUntil: true } });
      if (!u) throw new NotFoundError("Nutzer nicht gefunden.");
      const now = Date.now();
      const until = u.mfaLockedUntil?.getTime() ?? 0;
      if (until > now) throw new MfaLockedError(Math.ceil((until - now) / 1000));
      const failures = u.mfaFailedAttempts + 1;
      const lockSeconds = lockSecondsAfter(failures);
      const res = await prisma.user.updateMany({
        where: { id: userId, mfaFailedAttempts: u.mfaFailedAttempts, OR: [{ mfaLockedUntil: null }, { mfaLockedUntil: { lte: new Date(now) } }] },
        data: { mfaFailedAttempts: failures, ...(lockSeconds > 0 ? { mfaLockedUntil: new Date(now + lockSeconds * 1000) } : {}) },
      });
      if (res.count === 1) return { failures, lockSeconds };
    }
    // Dauerhaft verdrängt: viele gleichzeitige Versuche — wie gesperrt behandeln.
    throw new MfaLockedError(30);
  } catch (e) {
    releaseRate("mfa", userId);
    throw e;
  }
}

/** Der gezählte Versuch war falsch: ggf. Sperre protokollieren; wirft immer. */
async function failAttempt(who: Who, attempt: Attempt): Promise<never> {
  if (attempt.lockSeconds > 0) {
    await audit({ actor: who.actor, action: "mfa.lockout", entityType: "User", entityId: who.actor.userId, details: { failures: attempt.failures, seconds: attempt.lockSeconds } });
    throw new MfaLockedError(attempt.lockSeconds);
  }
  throw new ValidationError("Der Code ist ungültig.");
}

/** Erfolg: Zählung im Speicher zurückgeben (den Zähler der Datenbank setzt der Aufrufer im Erfolgs-Update zurück). */
function succeeded(who: Who): void {
  releaseRate("mfa", who.actor.userId);
}

function secretOf(user: MfaUser): Buffer {
  if (!user.totpSecretEnc) throw new ValidationError("MFA ist nicht eingerichtet.");
  return base32Decode(openSecret(user.totpSecretEnc, TOTP_SECRET_PURPOSE));
}

/**
 * Prüft einen TOTP-Code mit Sperre und Wiederverwendungsschutz. Bei Erfolg
 * ist der Zeitschritt verbraucht und der Fehlerzähler zurückgesetzt.
 */
async function consumeTotp(who: Who, user: MfaUser, code: string): Promise<number> {
  const secret = secretOf(user);
  const attempt = await reserveAttempt(who);
  const step = verifyTotp(secret, code, { lastUsedStep: user.totpLastStep });
  if (step === null) return failAttempt(who, attempt);
  // Bedingtes Update: zwei gleichzeitige Anfragen mit demselben Code —
  // nur eine gewinnt. Die Sperre setzt es zurück, auch wenn dieser Versuch
  // sie beim Zählen selbst gesetzt hat: Er lag innerhalb der Grenze.
  const res = await prisma.user.updateMany({
    where: { id: user.id, OR: [{ totpLastStep: null }, { totpLastStep: { lt: step } }] },
    data: { totpLastStep: step, mfaFailedAttempts: 0, mfaLockedUntil: null },
  });
  if (res.count !== 1) return failAttempt(who, attempt);
  succeeded(who);
  return step;
}

async function markSessionVerified(sessionId: string | undefined, at: Date) {
  if (sessionId) await prisma.session.update({ where: { id: sessionId }, data: { mfaVerifiedAt: at } });
}

// ---------------------------------------------------------------------------
// Anzeige
// ---------------------------------------------------------------------------

export type MfaOverview = {
  enabled: boolean;
  enabledAt: Date | null;
  required: boolean;
  recoveryCodesLeft: number;
  /** Offene Einrichtung: Secret, URI und QR-Code (nur für den Nutzer selbst). */
  pending: { secret: string; secretDisplay: string; uri: string; qrDataUrl: string } | null;
};

/** QR-Code als SVG-Data-URL (serverseitig gerendert, kein Client-Code nötig). */
export async function qrDataUrl(text: string): Promise<string> {
  const svg = await QRCode.toString(text, { type: "svg", margin: 1, errorCorrectionLevel: "M" });
  return `data:image/svg+xml;base64,${Buffer.from(svg, "utf8").toString("base64")}`;
}

export async function getMfaOverview(userId: string): Promise<MfaOverview> {
  const user = await loadMfaUser(userId);
  const [required, recoveryCodesLeft] = await Promise.all([
    isMfaRequired(),
    prisma.recoveryCode.count({ where: { userId, usedAt: null } }),
  ]);
  let pending: MfaOverview["pending"] = null;
  if (!user.totpEnabledAt && user.totpSecretEnc) {
    const secret = openSecret(user.totpSecretEnc, TOTP_SECRET_PURPOSE);
    const uri = otpauthUri({ secret, account: user.email, issuer: TOTP_ISSUER });
    pending = { secret, secretDisplay: formatSecretForDisplay(secret), uri, qrDataUrl: await qrDataUrl(uri) };
  }
  return { enabled: Boolean(user.totpEnabledAt), enabledAt: user.totpEnabledAt, required, recoveryCodesLeft, pending };
}

// ---------------------------------------------------------------------------
// Einrichten
// ---------------------------------------------------------------------------

/** Erzeugt (bzw. ersetzt) ein noch unbestätigtes Secret. */
export async function startTotpSetup(actor: Actor): Promise<void> {
  requireWebActor(actor);
  const user = await loadMfaUser(actor.userId);
  if (user.totpEnabledAt) throw new ValidationError("MFA ist bereits eingerichtet.");
  await prisma.user.update({
    where: { id: user.id },
    data: { totpSecretEnc: sealSecret(generateTotpSecret(), TOTP_SECRET_PURPOSE), totpLastStep: null },
  });
}

/**
 * Bestätigt die Einrichtung mit einem gültigen Code: MFA wird aktiv, die
 * aktuelle Sitzung gilt als bestätigt (alle anderen fragen beim nächsten
 * Aufruf nach dem Code). Liefert die 10 Wiederherstellungscodes im Klartext —
 * nur dieses eine Mal.
 */
export async function confirmTotpSetup(who: Who, code: string): Promise<string[]> {
  requireWebActor(who.actor);
  const user = await loadMfaUser(who.actor.userId);
  if (user.totpEnabledAt) throw new ValidationError("MFA ist bereits eingerichtet.");
  if (!user.totpSecretEnc) throw new ValidationError("Bitte die Einrichtung zuerst starten.");
  await consumeTotp(who, user, code);
  const codes = generateRecoveryCodes();
  const now = new Date();
  await prisma.$transaction(async (tx) => {
    await tx.user.update({ where: { id: user.id }, data: { totpEnabledAt: now } });
    await tx.recoveryCode.deleteMany({ where: { userId: user.id } });
    await tx.recoveryCode.createMany({ data: codes.map((c) => ({ userId: user.id, hash: hashRecoveryCode(normalizeRecoveryCode(c)!) })) });
    if (who.sessionId) await tx.session.update({ where: { id: who.sessionId }, data: { mfaVerifiedAt: now } });
    await audit({ actor: who.actor, action: "mfa.enable", entityType: "User", entityId: user.id }, tx);
  });
  return codes;
}

// ---------------------------------------------------------------------------
// Abfrage nach der Anmeldung
// ---------------------------------------------------------------------------

/** Zweiter Faktor per TOTP-Code; bestätigt die Sitzung. */
export async function verifySessionTotp(who: Who & { sessionId: string }, code: string): Promise<void> {
  const user = await loadMfaUser(who.actor.userId);
  if (!user.totpEnabledAt) throw new ValidationError("MFA ist nicht eingerichtet.");
  await consumeTotp(who, user, code);
  await markSessionVerified(who.sessionId, new Date());
}

/** Zweiter Faktor per Wiederherstellungscode (je Code einmal); bestätigt die Sitzung. */
export async function verifySessionRecoveryCode(who: Who & { sessionId: string }, input: string): Promise<{ left: number }> {
  const user = await loadMfaUser(who.actor.userId);
  if (!user.totpEnabledAt) throw new ValidationError("MFA ist nicht eingerichtet.");
  const attempt = await reserveAttempt(who);
  const normalized = normalizeRecoveryCode(input);
  if (!normalized) return failAttempt(who, attempt);
  const now = new Date();
  // Bedingtes Update: ein Code kann auch bei gleichzeitigen Anfragen nur einmal gelten.
  const res = await prisma.recoveryCode.updateMany({
    where: { userId: user.id, hash: hashRecoveryCode(normalized), usedAt: null },
    data: { usedAt: now },
  });
  if (res.count === 0) return failAttempt(who, attempt);
  await prisma.user.update({ where: { id: user.id }, data: { mfaFailedAttempts: 0, mfaLockedUntil: null } });
  succeeded(who);
  await markSessionVerified(who.sessionId, now);
  const left = await prisma.recoveryCode.count({ where: { userId: user.id, usedAt: null } });
  await audit({ actor: who.actor, action: "mfa.recovery_used", entityType: "User", entityId: user.id, details: { left } });
  return { left };
}

// ---------------------------------------------------------------------------
// Verwalten (eigene MFA)
// ---------------------------------------------------------------------------

/** Neue Wiederherstellungscodes (alte werden ungültig); nur mit gültigem Code. */
export async function regenerateRecoveryCodes(actor: Actor, code: string): Promise<string[]> {
  requireWebActor(actor);
  const user = await loadMfaUser(actor.userId);
  if (!user.totpEnabledAt) throw new ValidationError("MFA ist nicht eingerichtet.");
  await consumeTotp({ actor }, user, code);
  const codes = generateRecoveryCodes();
  await prisma.$transaction(async (tx) => {
    await tx.recoveryCode.deleteMany({ where: { userId: user.id } });
    await tx.recoveryCode.createMany({ data: codes.map((c) => ({ userId: user.id, hash: hashRecoveryCode(normalizeRecoveryCode(c)!) })) });
    await audit({ actor, action: "mfa.recovery_regenerate", entityType: "User", entityId: user.id }, tx);
  });
  return codes;
}

const CLEARED = { totpSecretEnc: null, totpEnabledAt: null, totpLastStep: null, mfaFailedAttempts: 0, mfaLockedUntil: null } as const;

/** Eigene MFA abschalten; nur mit gültigem Code und nicht, solange sie Pflicht ist. */
export async function disableTotp(actor: Actor, code: string): Promise<void> {
  requireWebActor(actor);
  if (await isMfaRequired()) throw new ValidationError("MFA ist für alle Pflicht und kann nicht abgeschaltet werden.");
  const user = await loadMfaUser(actor.userId);
  if (!user.totpEnabledAt) throw new ValidationError("MFA ist nicht eingerichtet.");
  await consumeTotp({ actor }, user, code);
  await prisma.$transaction(async (tx) => {
    await tx.user.update({ where: { id: user.id }, data: CLEARED });
    await tx.recoveryCode.deleteMany({ where: { userId: user.id } });
    await audit({ actor, action: "mfa.disable", entityType: "User", entityId: user.id }, tx);
  });
}

// ---------------------------------------------------------------------------
// Verwaltung (Admin)
// ---------------------------------------------------------------------------

function requireAdminActor(actor: Actor) {
  requireWebActor(actor);
  if (!canAdministrate(actor)) throw new AccessDeniedError();
}

/**
 * Setzt die MFA eines anderen Nutzers zurück: Secret und
 * Wiederherstellungscodes weg, alle Sitzungen beendet. Ist MFA Pflicht,
 * richtet er sie bei der nächsten Anmeldung neu ein.
 */
export async function resetUserMfa(actor: Actor, userId: string): Promise<void> {
  requireAdminActor(actor);
  if (userId === actor.userId) throw new ValidationError("Die eigene MFA bitte in den Einstellungen verwalten.");
  const user = await prisma.user.findUnique({ where: { id: userId }, select: { id: true } });
  if (!user) throw new NotFoundError("Nutzer nicht gefunden.");
  await prisma.$transaction(async (tx) => {
    await tx.user.update({ where: { id: userId }, data: CLEARED });
    await tx.recoveryCode.deleteMany({ where: { userId } });
    await tx.session.deleteMany({ where: { userId } });
    await audit({ actor, action: "mfa.reset", entityType: "User", entityId: userId }, tx);
  });
}

/** Schalter "MFA für alle Pflicht". Einschalten nur, wer selbst MFA hat (kein Aussperren). */
export async function setMfaRequired(actor: Actor, required: boolean): Promise<void> {
  requireAdminActor(actor);
  if (required) {
    const me = await loadMfaUser(actor.userId);
    if (!me.totpEnabledAt) throw new ValidationError("Richte zuerst deine eigene MFA ein, bevor du sie für alle zur Pflicht machst.");
  }
  await prisma.$transaction(async (tx) => {
    await tx.instanceSetting.upsert({
      where: { key: MFA_REQUIRED_KEY },
      create: { key: MFA_REQUIRED_KEY, value: required },
      update: { value: required },
    });
    await audit({ actor, action: "mfa.required", entityType: "InstanceSetting", entityId: MFA_REQUIRED_KEY, details: { required } }, tx);
  });
}
