import { describe, expect, it } from "vitest";

import {
  generateRecoveryCode,
  generateRecoveryCodes,
  hashRecoveryCode,
  lockSecondsAfter,
  normalizeRecoveryCode,
  RECOVERY_CODE_COUNT,
  sessionGate,
} from "@/lib/auth/mfa-policy";
import {
  base32Decode,
  base32Encode,
  generateTotpSecret,
  hotp,
  normalizeTotpInput,
  otpauthUri,
  totpAt,
  totpStep,
  verifyTotp,
  type TotpAlgorithm,
} from "@/lib/auth/totp";

const KEY_SHA1 = Buffer.from("12345678901234567890", "ascii");
const KEY_SHA256 = Buffer.from("12345678901234567890123456789012", "ascii");
const KEY_SHA512 = Buffer.from("1234567890".repeat(6) + "1234", "ascii");

describe("HOTP (RFC 4226, Anhang D)", () => {
  const expected = ["755224", "287082", "359152", "969429", "338314", "254676", "287922", "162583", "399871", "520489"];
  it.each(expected.map((code, counter) => [counter, code] as const))("Zähler %i → %s", (counter, code) => {
    expect(hotp(KEY_SHA1, counter)).toBe(code);
  });
});

describe("TOTP (RFC 6238, Anhang B, 8 Stellen)", () => {
  const vectors: Array<[number, string, string, string]> = [
    [59, "94287082", "46119246", "90693936"],
    [1111111109, "07081804", "68084774", "25091201"],
    [1111111111, "14050471", "67062674", "99943326"],
    [1234567890, "89005924", "91819424", "93441116"],
    [2000000000, "69279037", "90698825", "38618901"],
    [20000000000, "65353130", "77737706", "47863826"],
  ];
  const keys: Record<TotpAlgorithm, Buffer> = { sha1: KEY_SHA1, sha256: KEY_SHA256, sha512: KEY_SHA512 };
  for (const [t, sha1, sha256, sha512] of vectors) {
    it(`T=${t}`, () => {
      const at = t * 1000;
      expect(totpAt(keys.sha1, at, { digits: 8, algorithm: "sha1" })).toBe(sha1);
      expect(totpAt(keys.sha256, at, { digits: 8, algorithm: "sha256" })).toBe(sha256);
      expect(totpAt(keys.sha512, at, { digits: 8, algorithm: "sha512" })).toBe(sha512);
    });
  }

  it("Standard: 6 Stellen (die letzten 6 der 8-stelligen Werte)", () => {
    expect(totpAt(KEY_SHA1, 59_000)).toBe("287082");
    expect(totpAt(KEY_SHA1, 1111111109_000)).toBe("081804");
  });
});

describe("Base32 und Secret", () => {
  it("kodiert und dekodiert (RFC-4648-Beispiel)", () => {
    expect(base32Encode(KEY_SHA1)).toBe("GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ");
    expect(base32Decode("gezd gnbv gy3t qojq gezd gnbv gy3t qojq").equals(KEY_SHA1)).toBe(true);
    expect(() => base32Decode("01!")).toThrow();
  });

  it("neues Secret: 160 Bit, Base32, zufällig", () => {
    const a = generateTotpSecret();
    expect(a).toMatch(/^[A-Z2-7]{32}$/);
    expect(base32Decode(a)).toHaveLength(20);
    expect(generateTotpSecret()).not.toBe(a);
  });

  it("otpauth-URI", () => {
    const uri = otpauthUri({ secret: "ABC", account: "a@b.test", issuer: "Digital Brain" });
    expect(uri).toBe("otpauth://totp/Digital%20Brain:a%40b.test?secret=ABC&issuer=Digital+Brain&algorithm=SHA1&digits=6&period=30");
  });
});

describe("verifyTotp: Fenster und Wiederverwendung", () => {
  const now = 1_700_000_000_000;
  const step = totpStep(now);
  const codeAt = (s: number) => hotp(KEY_SHA1, s);

  it("akzeptiert den aktuellen Schritt und ±1, nicht ±2", () => {
    expect(verifyTotp(KEY_SHA1, codeAt(step), { nowMs: now })).toBe(step);
    expect(verifyTotp(KEY_SHA1, codeAt(step - 1), { nowMs: now })).toBe(step - 1);
    expect(verifyTotp(KEY_SHA1, codeAt(step + 1), { nowMs: now })).toBe(step + 1);
    expect(verifyTotp(KEY_SHA1, codeAt(step - 2), { nowMs: now })).toBeNull();
    expect(verifyTotp(KEY_SHA1, codeAt(step + 2), { nowMs: now })).toBeNull();
  });

  it("lehnt bereits verwendete und ältere Schritte ab", () => {
    expect(verifyTotp(KEY_SHA1, codeAt(step), { nowMs: now, lastUsedStep: step })).toBeNull();
    expect(verifyTotp(KEY_SHA1, codeAt(step - 1), { nowMs: now, lastUsedStep: step - 1 })).toBeNull();
    expect(verifyTotp(KEY_SHA1, codeAt(step), { nowMs: now, lastUsedStep: step - 1 })).toBe(step);
  });

  it("Eingabe: Leerzeichen egal, sonst nur genau 6 Ziffern", () => {
    const c = codeAt(step);
    expect(verifyTotp(KEY_SHA1, `${c.slice(0, 3)} ${c.slice(3)}`, { nowMs: now })).toBe(step);
    expect(verifyTotp(KEY_SHA1, `${c}0`, { nowMs: now })).toBeNull();
    expect(verifyTotp(KEY_SHA1, "", { nowMs: now })).toBeNull();
    expect(normalizeTotpInput("12a456")).toBeNull();
    expect(normalizeTotpInput(" 123 456 ")).toBe("123456");
  });

  it("falscher Schlüssel trifft nicht", () => {
    expect(verifyTotp(KEY_SHA256, codeAt(step), { nowMs: now })).toBeNull();
  });
});

describe("Sperre nach Fehlversuchen", () => {
  it("4 frei, ab dem 5. mit wachsender Wartezeit, höchstens 1 h", () => {
    expect([0, 1, 2, 3, 4].map(lockSecondsAfter)).toEqual([0, 0, 0, 0, 0]);
    expect(lockSecondsAfter(5)).toBe(30);
    expect(lockSecondsAfter(6)).toBe(60);
    expect(lockSecondsAfter(7)).toBe(120);
    expect(lockSecondsAfter(12)).toBe(3600);
    expect(lockSecondsAfter(1000)).toBe(3600);
  });
});

describe("Wiederherstellungscodes", () => {
  it("10 verschiedene Codes im Format xxxxx-xxxxx", () => {
    const codes = generateRecoveryCodes();
    expect(codes).toHaveLength(RECOVERY_CODE_COUNT);
    expect(new Set(codes).size).toBe(RECOVERY_CODE_COUNT);
    for (const c of codes) expect(c).toMatch(/^[a-z2-9]{5}-[a-z2-9]{5}$/);
  });

  it("Normalisierung: Groß/klein, Leerzeichen, Bindestrich egal; Fremdes abgelehnt", () => {
    const c = generateRecoveryCode();
    const n = normalizeRecoveryCode(c)!;
    expect(normalizeRecoveryCode(` ${c.toUpperCase()} `)).toBe(n);
    expect(normalizeRecoveryCode(c.replace("-", ""))).toBe(n);
    expect(normalizeRecoveryCode("abc")).toBeNull();
    expect(normalizeRecoveryCode("aaaaa-0aaaa")).toBeNull();
  });

  it("Hash ist stabil und enthält den Code nicht", () => {
    const n = normalizeRecoveryCode("abcde-fghjk")!;
    expect(hashRecoveryCode(n)).toBe(hashRecoveryCode(n));
    expect(hashRecoveryCode(n)).toMatch(/^[0-9a-f]{64}$/);
    expect(hashRecoveryCode(n)).not.toContain(n);
  });
});

describe("sessionGate", () => {
  const t0 = new Date("2026-01-01T00:00:00Z");
  const t1 = new Date("2026-01-02T00:00:00Z");
  it("ohne MFA: ok; mit Pflicht: setup", () => {
    expect(sessionGate({ mfaVerifiedAt: null, totpEnabledAt: null, mfaRequired: false })).toBe("ok");
    expect(sessionGate({ mfaVerifiedAt: null, totpEnabledAt: null, mfaRequired: true })).toBe("setup");
  });
  it("mit MFA: erst nach Bestätigung ok, Bestätigung muss nach dem Einrichten liegen", () => {
    expect(sessionGate({ mfaVerifiedAt: null, totpEnabledAt: t0, mfaRequired: false })).toBe("verify");
    expect(sessionGate({ mfaVerifiedAt: t1, totpEnabledAt: t0, mfaRequired: true })).toBe("ok");
    expect(sessionGate({ mfaVerifiedAt: t0, totpEnabledAt: t0, mfaRequired: false })).toBe("ok");
    expect(sessionGate({ mfaVerifiedAt: t0, totpEnabledAt: t1, mfaRequired: false })).toBe("verify");
  });
});
