import { describe, expect, it } from "vitest";

import { openSecret, sealSecret, SecretBoxError } from "@/lib/crypto/secret-box";

const A = { masterSecret: "test-geheimnis-a-mindestens-16" };
const B = { masterSecret: "test-geheimnis-b-mindestens-16" };

describe("secret-box", () => {
  it("verschlüsselt und entschlüsselt (auch Unicode und leer)", () => {
    for (const text of ["JBSWY3DPEHPK3PXP", "ghp_ÄÖÜ-€-😀", ""]) {
      const sealed = sealSecret(text, "mfa.totp", A);
      expect(sealed.startsWith("v1.")).toBe(true);
      expect(sealed).not.toContain(text || "\u0000");
      expect(openSecret(sealed, "mfa.totp", A)).toBe(text);
    }
  });

  it("zufälliger IV: gleicher Klartext ergibt verschiedene Chiffrate", () => {
    expect(sealSecret("x", "mfa.totp", A)).not.toBe(sealSecret("x", "mfa.totp", A));
  });

  it("anderer Zweck oder anderes AUTH_SECRET → Fehler", () => {
    const sealed = sealSecret("geheim", "mfa.totp", A);
    expect(() => openSecret(sealed, "git.token", A)).toThrow(SecretBoxError);
    expect(() => openSecret(sealed, "mfa.totp", B)).toThrow(SecretBoxError);
  });

  it("manipuliertes Chiffrat, falsche Version, Müll → Fehler", () => {
    const sealed = sealSecret("geheim", "mfa.totp", A);
    const raw = Buffer.from(sealed.slice(3), "base64url");
    raw[raw.length - 1] ^= 1;
    expect(() => openSecret(`v1.${raw.toString("base64url")}`, "mfa.totp", A)).toThrow(SecretBoxError);
    expect(() => openSecret(`v2.${sealed.slice(3)}`, "mfa.totp", A)).toThrow(SecretBoxError);
    expect(() => openSecret("v1.abc", "mfa.totp", A)).toThrow(SecretBoxError);
    expect(() => openSecret("nix", "mfa.totp", A)).toThrow(SecretBoxError);
  });

  it("verlangt ein ausreichend langes Grundgeheimnis und einen gültigen Zweck", () => {
    expect(() => sealSecret("x", "mfa.totp", { masterSecret: "kurz" })).toThrow(SecretBoxError);
    expect(() => sealSecret("x", "Mit Leerzeichen", A)).toThrow(SecretBoxError);
  });
});
