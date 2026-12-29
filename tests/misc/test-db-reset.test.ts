/** Sicherungen von `npm run test:db:reset` (scripts/test-db.mjs): nie die falsche Datenbank löschen. */
import { mkdirSync, mkdtempSync, rmSync, symlinkSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";

import { afterAll, describe, expect, it } from "vitest";

import { parseResetArgs, testDatabaseTarget, testDataDir } from "../../scripts/test-db.mjs";

const url = (name: string, server = "localhost:5433") => `postgresql://nutzer:kennwort@${server}/${name}`;
const target = (fileUrl: string | undefined, rest: Partial<Parameters<typeof testDatabaseTarget>[0]> = {}) =>
  testDatabaseTarget({ fileUrl, linkedWorktree: false, ...rest });

describe("Testdatenbank zurücksetzen: Ziel", () => {
  it("nimmt die Testdatenbank des Hauptrepos und eines Pakets", () => {
    expect(target(url("digitalbrain_test")).name).toBe("digitalbrain_test");
    const paket = target(url("digitalbrain_rag2_test"), { linkedWorktree: true, databaseUrl: url("digitalbrain_rag2") });
    expect(paket).toEqual({ name: "digitalbrain_rag2_test", url: url("digitalbrain_rag2_test"), adminUrl: url("postgres") });
    expect(target(url("digitalbrain_test", "127.0.0.1:5433")).name).toBe("digitalbrain_test");
  });

  it.each([
    "digitalbrain", "digitalbrain_e2e", "digitalbrain_rag", "digitalbrain_rag_e2e", "postgres", "template1", "",
    "andere_test", "test", "_test", "digitalbrain_test2", "digitalbrain_test_alt", "digitalbrain__test", "Digitalbrain_test",
    'digitalbrain_a"; DROP DATABASE digitalbrain; --_test', "digitalbrain_a%22b_test", "digitalbrain_test/x", "digitalbrain_test%0A",
  ])("lehnt den Namen ab: %s", (name) => {
    expect(() => target(url(name))).toThrow("muss digitalbrain_test");
  });

  it.each(["localhost:5432", "localhost", "db:5433", "192.0.2.1:5433", "localhost.example.com:5433"])("lehnt den Server ab: %s", (server) => {
    expect(() => target(url("digitalbrain_test", server))).toThrow("Nur die lokale Entwicklungsdatenbank");
  });

  it("lehnt Parameter ab, die den Server umlenken könnten", () => {
    expect(() => target(`${url("digitalbrain_test")}?host=db.example.com`)).toThrow("keine Parameter");
  });

  it("lehnt widersprüchliche oder fehlende Angaben ab", () => {
    expect(() => target(undefined)).toThrow("fehlt");
    expect(() => target(url("digitalbrain_a1_test"), { envUrl: url("digitalbrain_b1_test") })).toThrow("verschieden");
    expect(target(undefined, { envUrl: url("digitalbrain_test") }).name).toBe("digitalbrain_test");
    expect(() => target(url("digitalbrain_test"), { databaseUrl: url("digitalbrain_test") })).toThrow("dieselbe Datenbank");
    expect(() => target(url("digitalbrain_test"), { linkedWorktree: true })).toThrow("gehört dem Hauptrepo");
    expect(() => target(url("digitalbrain_test"), { nodeEnv: "production" })).toThrow("production");
    expect(() => target("mysql://localhost:5433/digitalbrain_test")).toThrow("keine PostgreSQL-Adresse");
  });

  it("nennt in Meldungen nie das Kennwort", () => {
    expect(() => target("kennwort kaputt")).toThrow(/^(?!.*kennwort).*$/);
  });
});

describe("Testdatenbank zurücksetzen: Aufruf und Datenordner", () => {
  const tmp = mkdtempSync(path.join(tmpdir(), "db-test-reset-"));
  afterAll(() => rmSync(tmp, { recursive: true, force: true }));

  it("löscht nur mit --ja und lehnt Unbekanntes ab", () => {
    expect(parseResetArgs([])).toEqual({ confirmed: false });
    expect(parseResetArgs(["--ja"])).toEqual({ confirmed: true });
    expect(() => parseResetArgs(["--ja", "digitalbrain"])).toThrow("Unbekannte Angabe");
  });

  it("nimmt data/test-app, aber nicht über eine Verknüpfung nach außen", () => {
    const eigen = path.join(tmp, "eigen");
    mkdirSync(path.join(eigen, "data", "test-app"), { recursive: true });
    expect(testDataDir(eigen)).toBe(path.join(eigen, "data", "test-app"));
    const fremd = path.join(tmp, "fremd");
    mkdirSync(fremd);
    symlinkSync(path.join(eigen, "data"), path.join(fremd, "data"), "junction");
    expect(() => testDataDir(fremd)).toThrow("Verknüpfung");
  });
});
