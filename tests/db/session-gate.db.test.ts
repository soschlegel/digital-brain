/**
 * Zentrale Sitzungsprüfung (lib/auth/session.ts) mit halber Sitzung:
 * requireActor/requireAdmin werfen, requirePageActor leitet zur MFA-Seite.
 * next/headers und next/navigation sind hier nachgebildet.
 */
import { beforeEach, describe, expect, it, vi } from "vitest";

const cookieJar = new Map<string, string>();
const requestHeaders = new Map<string, string>();
vi.mock("next/headers", () => ({
  cookies: async () => ({ get: (name: string) => (cookieJar.has(name) ? { name, value: cookieJar.get(name)! } : undefined) }),
  headers: async () => ({ get: (name: string) => requestHeaders.get(name.toLowerCase()) ?? null }),
}));
vi.mock("next/navigation", () => ({
  redirect: (url: string) => {
    throw new Error(`REDIRECT:${url}`);
  },
}));

const { requireActor, requireAdmin, requireAdminPage, requirePageActor, requirePendingSession, getSessionActor } = await import("@/lib/auth/session");
const { createDbSession } = await import("@/lib/auth/session-token");
const { confirmTotpSetup, startTotpSetup, TOTP_SECRET_PURPOSE, setMfaRequired } = await import("@/lib/auth/mfa");
const { openSecret } = await import("@/lib/crypto/secret-box");
const { base32Decode, totpAt } = await import("@/lib/auth/totp");
const { prisma } = await import("@/lib/prisma");
const { UnauthenticatedError } = await import("@/lib/errors");
const { hasTestDb, makeUser } = await import("./helpers");

process.env.AUTH_SECRET ||= "vitest-nur-fuer-tests-vitest-nur-fuer-tests";

function useToken(token: string | null) {
  cookieJar.clear();
  if (token) cookieJar.set("authjs.session-token", token);
}

async function adminWithMfa() {
  const { user, actor } = await makeUser("ADMIN");
  await startTotpSetup(actor);
  const u = await prisma.user.findUniqueOrThrow({ where: { id: user.id } });
  const code = totpAt(base32Decode(openSecret(u.totpSecretEnc!, TOTP_SECRET_PURPOSE)), Date.now());
  await confirmTotpSetup({ actor }, code);
  return { user, actor };
}

describe.skipIf(!hasTestDb)("lib/auth/session.ts mit halber Sitzung", () => {
  beforeEach(() => {
    useToken(null);
    requestHeaders.clear();
  });

  it("ohne Sitzung: 401 bzw. Anmeldeseite", async () => {
    await expect(requireActor()).rejects.toBeInstanceOf(UnauthenticatedError);
    await expect(requirePageActor()).rejects.toThrow("REDIRECT:/login");
  });

  it("ungültiges Cookie bzw. halbe Sitzung: aufgerufene Seite (Kopfzeile der Middleware) wird Ziel — nur interne", async () => {
    useToken("gibt-es-nicht");
    requestHeaders.set("x-digitalbrain-path", "/projekte/a/notizen?x=1");
    await expect(requirePageActor()).rejects.toThrow("REDIRECT:/login?callbackUrl=%2Fprojekte%2Fa%2Fnotizen%3Fx%3D1");
    requestHeaders.set("x-digitalbrain-path", "//evil.example/x");
    await expect(requirePageActor()).rejects.toThrow(/^REDIRECT:\/login$/);

    const { user } = await adminWithMfa();
    const { token } = await createDbSession(user.id);
    useToken(token);
    requestHeaders.set("x-digitalbrain-path", "/verwaltung");
    await expect(requirePageActor()).rejects.toThrow("REDIRECT:/mfa?ziel=%2Fverwaltung");
  });

  it("MFA eingerichtet, Sitzung nicht bestätigt: nichts außer der MFA-Seite", async () => {
    const { user } = await adminWithMfa();
    const { token } = await createDbSession(user.id);
    useToken(token);
    expect(await getSessionActor()).toBeNull();
    await expect(requireActor()).rejects.toBeInstanceOf(UnauthenticatedError);
    await expect(requireAdmin()).rejects.toBeInstanceOf(UnauthenticatedError);
    await expect(requirePageActor()).rejects.toThrow("REDIRECT:/mfa");
    await expect(requireAdminPage()).rejects.toThrow("REDIRECT:/mfa");
    await expect(requirePendingSession(["verify"])).resolves.toMatchObject({ gate: "verify" });
    await expect(requirePendingSession(["setup"])).rejects.toThrow();

    await prisma.session.update({ where: { sessionToken: token }, data: { mfaVerifiedAt: new Date() } });
    await expect(requireAdmin()).resolves.toMatchObject({ userId: user.id });
  });

  it("Pflicht ohne eigene MFA: nur die Einrichtungsseite", async () => {
    const admin = await adminWithMfa();
    const { user } = await makeUser();
    const { token } = await createDbSession(user.id);
    useToken(token);
    await expect(requireActor()).resolves.toMatchObject({ userId: user.id });
    await setMfaRequired(admin.actor, true);
    try {
      await expect(requireActor()).rejects.toBeInstanceOf(UnauthenticatedError);
      await expect(requirePageActor()).rejects.toThrow("REDIRECT:/mfa/einrichten");
      await expect(requirePendingSession(["setup"])).resolves.toMatchObject({ gate: "setup" });
    } finally {
      await setMfaRequired(admin.actor, false);
    }
    await expect(requireActor()).resolves.toMatchObject({ userId: user.id });
  });
});
