import { afterAll, beforeAll, describe, expect, it } from "vitest";

import type { Actor } from "@/lib/access/types";
import {
  confirmTotpSetup,
  disableTotp,
  getMfaOverview,
  MfaLockedError,
  regenerateRecoveryCodes,
  resetUserMfa,
  setMfaRequired,
  startTotpSetup,
  TOTP_SECRET_PURPOSE,
  verifySessionRecoveryCode,
  verifySessionTotp,
} from "@/lib/auth/mfa";
import { MFA_FREE_ATTEMPTS } from "@/lib/auth/mfa-policy";
import { isMfaRequired, MFA_REQUIRED_KEY } from "@/lib/auth/mfa-settings";
import { actorFromSessionToken, createDbSession, sessionStateFromToken } from "@/lib/auth/session-token";
import { base32Decode, hotp, totpStep } from "@/lib/auth/totp";
import { openSecret } from "@/lib/crypto/secret-box";
import { AccessDeniedError, ValidationError } from "@/lib/errors";
import { prisma } from "@/lib/prisma";
import { RATE_RULES } from "@/lib/rate-limit";

import { hasTestDb, makeUser } from "./helpers";

process.env.AUTH_SECRET ||= "vitest-nur-fuer-tests-vitest-nur-fuer-tests";

async function secretKey(userId: string): Promise<Buffer> {
  const u = await prisma.user.findUniqueOrThrow({ where: { id: userId } });
  return base32Decode(openSecret(u.totpSecretEnc!, TOTP_SECRET_PURPOSE));
}

/** Gültiger Code für den aktuellen Schritt + offset. */
async function codeFor(userId: string, offset = 0): Promise<string> {
  return hotp(await secretKey(userId), totpStep(Date.now()) + offset);
}

/** Verbrauchten Zeitschritt vergessen, damit ein Test mehrere Codes in derselben halben Minute nutzen kann. */
async function forgetLastStep(userId: string) {
  await prisma.user.update({ where: { id: userId }, data: { totpLastStep: null } });
}

async function sessionFor(userId: string) {
  const { token } = await createDbSession(userId);
  const s = await prisma.session.findUniqueOrThrow({ where: { sessionToken: token } });
  return { token, sessionId: s.id };
}

/** Nutzer mit eingerichteter MFA; liefert auch die Wiederherstellungscodes. */
async function userWithMfa(role: "USER" | "ADMIN" = "USER") {
  const { user, actor } = await makeUser(role);
  await startTotpSetup(actor);
  const { token, sessionId } = await sessionFor(user.id);
  const codes = await confirmTotpSetup({ actor, sessionId }, await codeFor(user.id));
  await forgetLastStep(user.id);
  return { user, actor, codes, token, sessionId };
}

describe.skipIf(!hasTestDb)("MFA mit Datenbank", () => {
  let initialRequired = false;
  beforeAll(async () => {
    initialRequired = await isMfaRequired();
    await prisma.instanceSetting.deleteMany({ where: { key: MFA_REQUIRED_KEY } });
  });
  afterAll(async () => {
    if (!initialRequired) await prisma.instanceSetting.deleteMany({ where: { key: MFA_REQUIRED_KEY } });
  });

  it("Einrichtung: Secret verschlüsselt, Bestätigung nur mit gültigem Code, 10 Codes gehasht", async () => {
    const { user, actor } = await makeUser();
    await startTotpSetup(actor);
    const row = await prisma.user.findUniqueOrThrow({ where: { id: user.id } });
    expect(row.totpSecretEnc).toMatch(/^v1\./);
    expect(row.totpEnabledAt).toBeNull();
    const overview = await getMfaOverview(user.id);
    expect(overview.pending?.uri).toContain("otpauth://totp/");
    expect(overview.pending?.qrDataUrl).toMatch(/^data:image\/svg\+xml;base64,/);
    expect(row.totpSecretEnc).not.toContain(overview.pending!.secret);

    const { sessionId, token } = await sessionFor(user.id);
    await expect(confirmTotpSetup({ actor, sessionId }, "000000")).rejects.toBeInstanceOf(ValidationError);
    const codes = await confirmTotpSetup({ actor, sessionId }, await codeFor(user.id));
    expect(codes).toHaveLength(10);
    const stored = await prisma.recoveryCode.findMany({ where: { userId: user.id } });
    expect(stored).toHaveLength(10);
    for (const s of stored) expect(codes.some((c) => s.hash.includes(c.replace("-", "")))).toBe(false);
    // Die Sitzung, in der eingerichtet wurde, ist vollwertig.
    expect((await sessionStateFromToken(token))?.gate).toBe("ok");
    // Audit ohne Secret oder Codes.
    const log = await prisma.auditLog.findFirstOrThrow({ where: { entityId: user.id, action: "mfa.enable" } });
    expect(JSON.stringify(log)).not.toContain(overview.pending!.secret);
  });

  it("halbe Sitzung: kein Akteur, bis der Code bestätigt ist; Code nur einmal gültig", async () => {
    const { user, actor } = await userWithMfa();
    const { token, sessionId } = await sessionFor(user.id);
    expect((await sessionStateFromToken(token))?.gate).toBe("verify");
    expect(await actorFromSessionToken(token)).toBeNull();

    const code = await codeFor(user.id);
    await verifySessionTotp({ actor, sessionId }, code);
    expect((await sessionStateFromToken(token))?.gate).toBe("ok");
    expect(await actorFromSessionToken(token)).toEqual(actor);

    // Derselbe Code in einer zweiten Sitzung: abgelehnt (Wiederverwendung).
    const other = await sessionFor(user.id);
    await expect(verifySessionTotp({ actor, sessionId: other.sessionId }, code)).rejects.toBeInstanceOf(ValidationError);
    expect((await sessionStateFromToken(other.token))?.gate).toBe("verify");
    // Auch ein älterer Schritt zählt nicht mehr.
    await expect(verifySessionTotp({ actor, sessionId: other.sessionId }, await codeFor(user.id, -1))).rejects.toBeInstanceOf(ValidationError);
    // Der nächste Schritt (im Fenster) schon.
    await verifySessionTotp({ actor, sessionId: other.sessionId }, await codeFor(user.id, 1));
    expect((await sessionStateFromToken(other.token))?.gate).toBe("ok");
  });

  it("Sperre nach 5 Fehlversuchen, auch ein richtiger Code hilft dann nicht; in der DB gehalten", async () => {
    const { user, actor } = await userWithMfa();
    const { sessionId } = await sessionFor(user.id);
    for (let i = 0; i < 4; i++) {
      await expect(verifySessionTotp({ actor, sessionId }, "000000")).rejects.toBeInstanceOf(ValidationError);
    }
    await expect(verifySessionTotp({ actor, sessionId }, "000000")).rejects.toBeInstanceOf(MfaLockedError);
    await expect(verifySessionTotp({ actor, sessionId }, await codeFor(user.id))).rejects.toBeInstanceOf(MfaLockedError);
    await expect(verifySessionRecoveryCode({ actor, sessionId }, "abcde-fghjk")).rejects.toBeInstanceOf(MfaLockedError);
    const row = await prisma.user.findUniqueOrThrow({ where: { id: user.id } });
    expect(row.mfaFailedAttempts).toBe(5);
    expect(row.mfaLockedUntil!.getTime()).toBeGreaterThan(Date.now() + 20_000);
    expect(await prisma.auditLog.count({ where: { entityId: user.id, action: "mfa.lockout" } })).toBe(1);

    // Nach Ablauf: nächster Fehlversuch sperrt doppelt so lang; Erfolg setzt zurück.
    await prisma.user.update({ where: { id: user.id }, data: { mfaLockedUntil: new Date(Date.now() - 1000) } });
    await expect(verifySessionTotp({ actor, sessionId }, "000000")).rejects.toMatchObject({ retryAfterSeconds: 60 });
    await prisma.user.update({ where: { id: user.id }, data: { mfaLockedUntil: null } });
    await verifySessionTotp({ actor, sessionId }, await codeFor(user.id));
    const after = await prisma.user.findUniqueOrThrow({ where: { id: user.id } });
    expect(after.mfaFailedAttempts).toBe(0);
  });

  it("gleichzeitige Fehlversuche (TOTP): höchstens 5 Prüfungen, danach gesperrt — auch für den richtigen Code", async () => {
    const { user, actor } = await userWithMfa();
    const { sessionId } = await sessionFor(user.id);
    const wrong = Array.from({ length: 25 }, (_, i) => String(100000 + i * 7919).slice(0, 6));
    const results = await Promise.allSettled(wrong.map((c) => verifySessionTotp({ actor, sessionId }, c)));
    const reasons = results.map((r) => (r.status === "rejected" ? r.reason : null));
    expect(reasons.every((r) => r instanceof ValidationError || r instanceof MfaLockedError)).toBe(true);
    // Genau 5 Versuche wurden gezählt und geprüft; 4 „ungültig“, der 5. sperrt, der Rest wartet.
    expect(reasons.filter((r) => r instanceof ValidationError && !(r instanceof MfaLockedError))).toHaveLength(MFA_FREE_ATTEMPTS - 1);
    const row = await prisma.user.findUniqueOrThrow({ where: { id: user.id } });
    expect(row.mfaFailedAttempts).toBe(MFA_FREE_ATTEMPTS);
    expect(row.mfaLockedUntil!.getTime()).toBeGreaterThan(Date.now());
    expect(await prisma.auditLog.count({ where: { entityId: user.id, action: "mfa.lockout" } })).toBe(1);
    await expect(verifySessionTotp({ actor, sessionId }, await codeFor(user.id))).rejects.toBeInstanceOf(MfaLockedError);
  });

  it("gleichzeitige Fehlversuche (Wiederherstellungscode): höchstens 5 Prüfungen, danach gesperrt", async () => {
    const { user, actor, codes } = await userWithMfa();
    const { sessionId } = await sessionFor(user.id);
    const guess = (i: number) => `abcde-${"fghjkmnpqr"[i % 10]}${"stuvw"[Math.floor(i / 10)]}xyz`;
    const results = await Promise.allSettled(Array.from({ length: 25 }, (_, i) => verifySessionRecoveryCode({ actor, sessionId }, guess(i))));
    expect(results.every((r) => r.status === "rejected")).toBe(true);
    const row = await prisma.user.findUniqueOrThrow({ where: { id: user.id } });
    expect(row.mfaFailedAttempts).toBe(MFA_FREE_ATTEMPTS);
    await expect(verifySessionRecoveryCode({ actor, sessionId }, codes[0])).rejects.toBeInstanceOf(MfaLockedError);
    expect(await prisma.recoveryCode.count({ where: { userId: user.id, usedAt: null } })).toBe(10);
  });

  it("Grenze im Speicher je Nutzer: nach 10 Fehlversuchen in 15 min Wartezeit, auch ohne Sperre in der DB", async () => {
    const { user, actor } = await userWithMfa();
    const { sessionId } = await sessionFor(user.id);
    const unlock = () => prisma.user.update({ where: { id: user.id }, data: { mfaFailedAttempts: 0, mfaLockedUntil: null } });
    for (let i = 0; i < RATE_RULES.mfa.limit; i++) {
      await unlock();
      await expect(verifySessionTotp({ actor, sessionId }, "000000")).rejects.toBeInstanceOf(ValidationError);
    }
    await unlock();
    await expect(verifySessionTotp({ actor, sessionId }, await codeFor(user.id))).rejects.toBeInstanceOf(MfaLockedError);
    // Nichts wurde in der Datenbank gezählt.
    expect((await prisma.user.findUniqueOrThrow({ where: { id: user.id } })).mfaFailedAttempts).toBe(0);
  });

  it("Erfolge verbrauchen die Grenze im Speicher nicht", async () => {
    const { user, actor } = await userWithMfa();
    for (let i = 0; i < RATE_RULES.mfa.limit + 2; i++) {
      const { sessionId } = await sessionFor(user.id);
      await forgetLastStep(user.id);
      await verifySessionTotp({ actor, sessionId }, await codeFor(user.id));
    }
  });

  it("Wiederherstellungscode: bestätigt die Sitzung, gilt nur einmal; Neu-Erzeugen macht alte ungültig", async () => {
    const { user, actor, codes } = await userWithMfa();
    const s1 = await sessionFor(user.id);
    expect(await verifySessionRecoveryCode({ actor, sessionId: s1.sessionId }, codes[0].toUpperCase())).toEqual({ left: 9 });
    expect((await sessionStateFromToken(s1.token))?.gate).toBe("ok");
    const s2 = await sessionFor(user.id);
    await expect(verifySessionRecoveryCode({ actor, sessionId: s2.sessionId }, codes[0])).rejects.toBeInstanceOf(ValidationError);

    await expect(regenerateRecoveryCodes(actor, "000000")).rejects.toBeInstanceOf(ValidationError);
    const fresh = await regenerateRecoveryCodes(actor, await codeFor(user.id));
    expect(fresh).toHaveLength(10);
    await expect(verifySessionRecoveryCode({ actor, sessionId: s2.sessionId }, codes[1])).rejects.toBeInstanceOf(ValidationError);
    await verifySessionRecoveryCode({ actor, sessionId: s2.sessionId }, fresh[0]);
  });

  it("Abschalten nur mit gültigem Code", async () => {
    const { user, actor } = await userWithMfa();
    await expect(disableTotp(actor, "000000")).rejects.toBeInstanceOf(ValidationError);
    await disableTotp(actor, await codeFor(user.id));
    const row = await prisma.user.findUniqueOrThrow({ where: { id: user.id } });
    expect(row.totpSecretEnc).toBeNull();
    expect(row.totpEnabledAt).toBeNull();
    expect(await prisma.recoveryCode.count({ where: { userId: user.id } })).toBe(0);
  });

  it("Pflicht: nur wer selbst MFA hat; ohne MFA nur Einrichtung; Abschalten gesperrt; API-Key-Akteure nie", async () => {
    const { actor: adminWithout } = await makeUser("ADMIN");
    await expect(setMfaRequired(adminWithout, true)).rejects.toBeInstanceOf(ValidationError);
    const { actor: plain } = await makeUser();
    await expect(setMfaRequired(plain, true)).rejects.toBeInstanceOf(AccessDeniedError);
    const apiKeyActor: Actor = { kind: "apiKey", userId: adminWithout.userId, userRole: "ADMIN", apiKeyId: "x", scopes: [] };
    await expect(setMfaRequired(apiKeyActor, false)).rejects.toBeInstanceOf(AccessDeniedError);

    const admin = await userWithMfa("ADMIN");
    const { user: other } = await makeUser();
    const otherSession = await sessionFor(other.id);
    try {
      await setMfaRequired(admin.actor, true);
      expect(await isMfaRequired()).toBe(true);
      expect((await sessionStateFromToken(otherSession.token))?.gate).toBe("setup");
      expect(await actorFromSessionToken(otherSession.token)).toBeNull();
      // Wer MFA hat und bestätigt ist, bleibt vollwertig.
      expect((await sessionStateFromToken(admin.token))?.gate).toBe("ok");
      await expect(disableTotp(admin.actor, await codeFor(admin.user.id))).rejects.toThrow("Pflicht");
    } finally {
      await setMfaRequired(admin.actor, false);
    }
    expect((await sessionStateFromToken(otherSession.token))?.gate).toBe("ok");
  });

  it("Admin setzt zurück: Secret und Codes weg, alle Sitzungen beendet; nicht bei sich selbst", async () => {
    const admin = await userWithMfa("ADMIN");
    const target = await userWithMfa();
    await expect(resetUserMfa(target.actor, admin.user.id)).rejects.toBeInstanceOf(AccessDeniedError);
    await expect(resetUserMfa(admin.actor, admin.user.id)).rejects.toBeInstanceOf(ValidationError);
    await resetUserMfa(admin.actor, target.user.id);
    const row = await prisma.user.findUniqueOrThrow({ where: { id: target.user.id } });
    expect(row.totpSecretEnc).toBeNull();
    expect(row.totpEnabledAt).toBeNull();
    expect(await prisma.recoveryCode.count({ where: { userId: target.user.id } })).toBe(0);
    expect(await prisma.session.count({ where: { userId: target.user.id } })).toBe(0);
    expect(await sessionStateFromToken(target.token)).toBeNull();
    expect(await prisma.auditLog.count({ where: { entityId: target.user.id, action: "mfa.reset" } })).toBe(1);
  });

  it("neues Einrichten verlangt die Bestätigung auch in älteren, schon bestätigten Sitzungen", async () => {
    const { user, actor, token } = await userWithMfa();
    expect((await sessionStateFromToken(token))?.gate).toBe("ok");
    await disableTotp(actor, await codeFor(user.id));
    await forgetLastStep(user.id);
    await startTotpSetup(actor);
    const fresh = await sessionFor(user.id);
    await confirmTotpSetup({ actor, sessionId: fresh.sessionId }, await codeFor(user.id));
    expect((await sessionStateFromToken(fresh.token))?.gate).toBe("ok");
    expect((await sessionStateFromToken(token))?.gate).toBe("verify");
  });
});
