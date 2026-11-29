/**
 * Der Stack reicht optionale Variablen als `${VAR:-}` durch: Leer muss
 * überall den Standard bedeuten, nie 0 („aus“, „sofort“, „unbegrenzt“).
 */
import { describe, expect, it } from "vitest";

import { cspReportEnabled } from "@/lib/csp";
import { positiveIntFromEnv, positiveNumberFromEnv } from "@/lib/env-number";
import { maxPushBytes, requestTimeoutMs } from "@/lib/git/http";
import { mirrorMaxBytes, mirrorTimeoutMs } from "@/lib/git/mirror";
import { rateLimitEnabled } from "@/lib/rate-limit";

describe("Zahlen aus Umgebungsvariablen", () => {
  it("leer, Leerzeichen, 0, negativ und Unsinn ergeben den Standard", () => {
    for (const v of [undefined, "", "  ", "0", "-5", "abc", "NaN", "Infinity"]) {
      expect(positiveNumberFromEnv(v, 42)).toBe(42);
      expect(positiveIntFromEnv(v, 42)).toBe(42);
    }
  });

  it("gültige Werte gelten, ganze Zahlen werden abgerundet", () => {
    expect(positiveNumberFromEnv(" 1.5 ", 42)).toBe(1.5);
    expect(positiveIntFromEnv("1.5", 42)).toBe(1);
    expect(positiveIntFromEnv("0.2", 42)).toBe(1);
    expect(positiveIntFromEnv("500", 2000)).toBe(500);
  });
});

describe("Leere Variablen aus dem Stack", () => {
  const empty = {
    GIT_MAX_PUSH_BYTES: "",
    GIT_HTTP_TIMEOUT_MS: "",
    GIT_MIRROR_MAX_BYTES: "",
    GIT_MIRROR_TIMEOUT_MS: "",
    RATE_LIMIT: "",
    CSP_REPORT: "",
  };

  it("Git-Grenzen fallen auf ihre Standards zurück", () => {
    expect(maxPushBytes(empty)).toBe(2 * 1024 ** 3);
    expect(requestTimeoutMs(empty)).toBe(60 * 60_000);
    expect(mirrorMaxBytes(empty)).toBe(2 * 1024 ** 3);
    expect(mirrorTimeoutMs(empty)).toBe(15 * 60_000);
  });

  it("gesetzte Git-Grenzen gelten", () => {
    const env = {
      GIT_MAX_PUSH_BYTES: "1048576.7",
      GIT_HTTP_TIMEOUT_MS: "5000",
      GIT_MIRROR_MAX_BYTES: "1000",
      GIT_MIRROR_TIMEOUT_MS: "2000",
    };
    expect(maxPushBytes(env)).toBe(1048576);
    expect(requestTimeoutMs(env)).toBe(5000);
    expect(mirrorMaxBytes(env)).toBe(1000);
    expect(mirrorTimeoutMs(env)).toBe(2000);
  });

  it("Begrenzungen bleiben an, CSP-Berichte aus", () => {
    expect(rateLimitEnabled(empty)).toBe(true);
    expect(cspReportEnabled(empty.CSP_REPORT)).toBe(false);
  });
});
