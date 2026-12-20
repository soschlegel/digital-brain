// Projektwerte der Agenten-Skills (.claude/skills/projekt.json) für das Brain.
// Die Logik selbst kommt aus der Skills-Vorlage und hat dort ihre eigenen
// Tests (.claude/skills/**/*.test.ts); hier nur, dass die Werte das
// gewohnte Verhalten ergeben: Datenbanknamen, .env, Ports, Schutz.
import { readFileSync } from "node:fs";
import path from "node:path";

import { describe, expect, it } from "vitest";

import { pruefeKonfiguration } from "../.claude/skills/_gemeinsam/konfiguration.mjs";
import {
  buildPackageEnv,
  checkPackageName,
  databasesToDrop,
  isProtectedDatabase,
  loginPlan,
  parseEnv,
  portCandidates,
  refuseRemoval,
  worktreePathFor,
} from "../.claude/skills/_gemeinsam/logik.mjs";

const geprueft = pruefeKonfiguration(JSON.parse(readFileSync(path.join(import.meta.dirname, "..", ".claude", "skills", "projekt.json"), "utf8")));
if (!geprueft.ok) throw new Error(`projekt.json ungültig: ${geprueft.fehler.join("; ")}`);
const konfig = geprueft.konfig;

describe("Paketname", () => {
  it("lehnt reservierte Namen ab, die geschützte Datenbanken oder Branches ergäben", () => {
    for (const n of ["e2e", "test", "main", "aufbau"]) expect(checkPackageName(n, konfig).ok).toBe(false);
    expect(checkPackageName("skills", konfig).ok).toBe(true);
  });
});

describe("Datenbanken", () => {
  it("schützt Haupt-, E2E-, Test- und Systemdatenbanken", () => {
    for (const n of ["digitalbrain", "digitalbrain_e2e", "digitalbrain_test", "postgres", "template1", "anderes", "digitalbrain_X"]) {
      expect(isProtectedDatabase(n, konfig)).toBe(true);
    }
    expect(isProtectedDatabase("digitalbrain_skills_test", konfig)).toBe(false);
  });

  const existing = [
    "digitalbrain",
    "digitalbrain_e2e",
    "digitalbrain_test",
    "digitalbrain_mcp",
    "digitalbrain_mcp_test",
    "digitalbrain_mcp_e2e",
    "digitalbrain_mcpbinaer",
    "digitalbrain_mcpbinaer_test",
    "postgres",
  ];

  it("wählt nur digitalbrain_<paket> und digitalbrain_<paket>_*", () => {
    expect(databasesToDrop("mcp", existing, konfig)).toEqual(["digitalbrain_mcp", "digitalbrain_mcp_e2e", "digitalbrain_mcp_test"]);
    expect(databasesToDrop("mcpbinaer", existing, konfig)).toEqual(["digitalbrain_mcpbinaer", "digitalbrain_mcpbinaer_test"]);
    expect(databasesToDrop("e2e", existing, konfig)).toEqual([]);
    expect(databasesToDrop("test", existing, konfig)).toEqual([]);
  });
});

describe(".env eines Pakets", () => {
  const template = [
    "# Kommentar bleibt",
    'DATABASE_URL="postgresql://u:p@localhost:5433/digitalbrain"',
    'PORT="3000"',
    'AUTH_SECRET="bitte-ersetzen"',
    'AUTH_URL="http://localhost:3000"',
    'INITIAL_ADMIN_EMAIL="admin@example.test"',
    'TEST_DATABASE_URL="postgresql://u:p@localhost:5433/digitalbrain_test"',
    "#E2E_PORT=",
    "",
  ].join("\n");
  const opts = { paket: "skills", port: 3040, worktreePath: "C:\\r\\digital-brain-skills", secret: "geheim" };

  it("setzt Datenbanken, Port und Adresse in Anführungszeichen, behält den Rest", () => {
    const text = buildPackageEnv(template, opts, konfig);
    expect(parseEnv(text)).toMatchObject({
      DATABASE_URL: "postgresql://u:p@localhost:5433/digitalbrain_skills",
      PORT: "3040",
      AUTH_URL: "http://localhost:3040",
      AUTH_SECRET: "geheim",
      INITIAL_ADMIN_EMAIL: "admin@example.test",
      ENABLE_DEV_LOGIN: "true",
      TEST_DATABASE_URL: "postgresql://u:p@localhost:5433/digitalbrain_skills_test",
      E2E_DATABASE_NAME: "digitalbrain_skills_e2e",
      E2E_PORT: "3240",
    });
    expect(text).toContain("# Kommentar bleibt");
    expect(text).toContain('PORT="3040"');
  });

  it("ersetzt leeres AUTH_SECRET, behält ein echtes", () => {
    expect(parseEnv(buildPackageEnv(template.replace("bitte-ersetzen", ""), opts, konfig)).AUTH_SECRET).toBe("geheim");
    expect(parseEnv(buildPackageEnv(template.replace("bitte-ersetzen", "echt"), opts, konfig)).AUTH_SECRET).toBe("echt");
  });
});

describe("Ports und Pfade", () => {
  it("überspringt belegte Ports und deren E2E-Ports (+200), 3000/3200 gehören dem Hauptrepo", () => {
    const c = portCandidates([3010, 3210, 3220, 3030, 3230], konfig);
    expect(c[0]).toBe(3040);
    expect(c).not.toContain(3000);
    expect(c).not.toContain(3020);
    expect(Math.max(...c)).toBeLessThan(3200);
  });

  it("legt den Worktree als digital-brain-<paket> neben das Hauptrepo und entfernt ihn dort", () => {
    const main = path.resolve("/repos/digital-brain");
    const wt = worktreePathFor(main, "skills", konfig);
    expect(wt).toBe(path.join(path.dirname(main), "digital-brain-skills"));
    expect(refuseRemoval({ mainRoot: main, worktreePath: wt, branch: "paket/skills", konfig })).toBeNull();
    expect(refuseRemoval({ mainRoot: main, worktreePath: main, branch: "paket/skills", konfig })).not.toBeNull();
  });
});

describe("ansehen", () => {
  it("meldet sich als Admin aus INITIAL_ADMIN_EMAIL an, mit --als nutzer als Konto auf example.com", () => {
    const env = { INITIAL_ADMIN_EMAIL: "admin@example.test" };
    expect(loginPlan(konfig.ansehen, null, env)).toMatchObject({ ok: true, seite: "/login", knopf: "Anmelden", felder: [{ wert: "admin@example.test" }] });
    const nutzer = loginPlan(konfig.ansehen, "nutzer", env);
    expect(nutzer).toMatchObject({ ok: true, seite: "/login", knopf: "Anmelden" });
    if (nutzer.ok) {
      expect(nutzer.felder[0].wert).toMatch(/@example\.com$/);
      expect(nutzer.vorbereitung?.node).toContain("scripts/dev-nutzer.ts");
    }
  });
});
