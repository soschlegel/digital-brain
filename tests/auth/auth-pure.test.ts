import { describe, expect, it } from "vitest";

import { generateKey, hashKey, keyMatches, keyPrefixOf, keyUsable } from "@/lib/auth/api-key-format";
import { bearerToken } from "@/lib/auth/api-keys";
import { devLoginAllowed, isTestDatabase } from "@/lib/auth/dev-login";
import { decideSignIn, normalizeEmail } from "@/lib/auth/invite";
import { sessionTokenFromCookieHeader } from "@/lib/auth/session-token";

describe("API-Key-Format", () => {
  it("erzeugt Klartext, Präfix und SHA-256", () => {
    const k = generateKey();
    expect(k.secret).toMatch(/^dbk_[0-9a-f]{12}_[A-Za-z0-9_-]{43}$/);
    expect(k.secret.startsWith(`${k.prefix}_`)).toBe(true);
    expect(k.hash).toBe(hashKey(k.secret));
    expect(k.hash).toMatch(/^[0-9a-f]{64}$/);
    expect(keyPrefixOf(k.secret)).toBe(k.prefix);
    expect(keyMatches(k.secret, k.hash)).toBe(true);
    expect(keyMatches(`${k.secret.slice(0, -1)}x`, k.hash)).toBe(false);
  });

  it("zwei Keys sind verschieden", () => {
    expect(generateKey().secret).not.toBe(generateKey().secret);
  });

  it("lehnt falsche Formate ab", () => {
    expect(keyPrefixOf("abc")).toBeNull();
    expect(keyPrefixOf("dbk_123_abc")).toBeNull();
  });

  it("Ablauf und Widerruf", () => {
    const now = new Date("2026-01-01T00:00:00Z");
    expect(keyUsable({ revokedAt: null, expiresAt: null }, now)).toBe(true);
    expect(keyUsable({ revokedAt: now, expiresAt: null }, now)).toBe(false);
    expect(keyUsable({ revokedAt: null, expiresAt: now }, now)).toBe(false);
    expect(keyUsable({ revokedAt: null, expiresAt: new Date(now.getTime() + 1000) }, now)).toBe(true);
  });

  it("liest Bearer-Token", () => {
    expect(bearerToken("Bearer dbk_x")).toBe("dbk_x");
    expect(bearerToken("bearer   dbk_x ")).toBe("dbk_x");
    expect(bearerToken("Basic abc")).toBeNull();
    expect(bearerToken(null)).toBeNull();
  });
});

describe("Einladung", () => {
  it("normalisiert E-Mails", () => {
    expect(normalizeEmail("  Max@Example.TEST ")).toBe("max@example.test");
    expect(normalizeEmail("kein-at")).toBeNull();
    expect(normalizeEmail(null)).toBeNull();
  });

  it("nur Eingeladene mit bestätigter Adresse, nicht gesperrt", () => {
    expect(decideSignIn({ email: "a@b.de", emailVerified: true, known: { status: "INVITED" } })).toEqual({ ok: true });
    expect(decideSignIn({ email: "a@b.de", emailVerified: true, known: { status: "ACTIVE" } })).toEqual({ ok: true });
    expect(decideSignIn({ email: "a@b.de", emailVerified: true, known: null })).toEqual({ ok: false, reason: "not-invited" });
    expect(decideSignIn({ email: "a@b.de", emailVerified: true, known: { status: "BLOCKED" } })).toEqual({ ok: false, reason: "blocked" });
    expect(decideSignIn({ email: "a@b.de", emailVerified: false, known: { status: "ACTIVE" } })).toEqual({ ok: false, reason: "unverified" });
    expect(decideSignIn({ email: undefined, emailVerified: true, known: null })).toEqual({ ok: false, reason: "no-email" });
  });
});

describe("Dev-Login", () => {
  const base = { ENABLE_DEV_LOGIN: "true" } as unknown as NodeJS.ProcessEnv;

  it("nur mit ENABLE_DEV_LOGIN=true", () => {
    expect(devLoginAllowed({ NODE_ENV: "development" } as unknown as NodeJS.ProcessEnv)).toBe(false);
    expect(devLoginAllowed({ ...base, NODE_ENV: "development" })).toBe(true);
  });

  it("in Produktion nur für E2E mit Testdatenbank", () => {
    expect(devLoginAllowed({ ...base, NODE_ENV: "production" })).toBe(false);
    expect(devLoginAllowed({ ...base, NODE_ENV: "production", E2E_PRODUCTION_DEV_LOGIN: "e2e-only", DATABASE_URL: "postgresql://x@h/digitalbrain" })).toBe(false);
    expect(devLoginAllowed({ ...base, NODE_ENV: "production", E2E_PRODUCTION_DEV_LOGIN: "e2e-only", DATABASE_URL: "postgresql://x@h/digitalbrain_e2e" })).toBe(true);
    expect(devLoginAllowed({ ...base, NODE_ENV: "production", DATABASE_URL: "postgresql://x@h/digitalbrain_e2e" })).toBe(false);
  });

  it("erkennt Testdatenbanken", () => {
    expect(isTestDatabase("postgresql://u:p@localhost:5433/digitalbrain_test")).toBe(true);
    expect(isTestDatabase("postgresql://u:p@localhost:5433/digitalbrain_e2e_x")).toBe(false);
    expect(isTestDatabase("unsinn")).toBe(false);
  });
});

describe("Sitzungs-Cookie", () => {
  it("findet beide Cookie-Namen", () => {
    expect(sessionTokenFromCookieHeader("a=1; authjs.session-token=abc; b=2")).toBe("abc");
    expect(sessionTokenFromCookieHeader("__Secure-authjs.session-token=xyz")).toBe("xyz");
    expect(sessionTokenFromCookieHeader("a=1")).toBeNull();
    expect(sessionTokenFromCookieHeader(undefined)).toBeNull();
  });
});
