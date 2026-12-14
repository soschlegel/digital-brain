import path from "node:path";

import { describe, expect, it } from "vitest";

import {
  buildPackageEnv,
  checkPackageName,
  checkPagePath,
  checkPort,
  checkTestPath,
  commandLineReferences,
  databasesToDrop,
  excerpt,
  imageName,
  isProtectedDatabase,
  parseArgs,
  parseEnv,
  portCandidates,
  refuseRemoval,
  selectProcesses,
  worktreePathFor,
} from "../.claude/skills/_gemeinsam/logik.mjs";

describe("Paketname", () => {
  it("nimmt kurze Namen aus Kleinbuchstaben und Ziffern", () => {
    expect(checkPackageName("skills")).toEqual({ ok: true, name: "skills" });
    expect(checkPackageName("mcpbinaer2").ok).toBe(true);
  });

  it.each(["", "a", "1abc", "Mcp", "mcp-binaer", "mcp_binaer", "a/b", "..", "x".repeat(22), "abc ", "abc;rm"])("lehnt %j ab", (n) => {
    expect(checkPackageName(n).ok).toBe(false);
  });

  it("lehnt reservierte Namen ab, die geschützte Datenbanken oder Branches ergäben", () => {
    for (const n of ["e2e", "test", "main", "aufbau"]) expect(checkPackageName(n).ok).toBe(false);
  });

  it("lehnt Nicht-Zeichenketten ab", () => {
    expect(checkPackageName(undefined).ok).toBe(false);
  });
});

describe("Datenbanken", () => {
  it("schützt Haupt-, E2E-, Test- und Systemdatenbanken", () => {
    for (const n of ["digitalbrain", "digitalbrain_e2e", "digitalbrain_test", "postgres", "template1", "anderes", "digitalbrain_X"]) {
      expect(isProtectedDatabase(n)).toBe(true);
    }
    expect(isProtectedDatabase("digitalbrain_skills_test")).toBe(false);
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
    expect(databasesToDrop("mcp", existing)).toEqual(["digitalbrain_mcp", "digitalbrain_mcp_e2e", "digitalbrain_mcp_test"]);
    expect(databasesToDrop("mcpbinaer", existing)).toEqual(["digitalbrain_mcpbinaer", "digitalbrain_mcpbinaer_test"]);
  });

  it("liefert für reservierte oder ungültige Namen nichts", () => {
    expect(databasesToDrop("e2e", existing)).toEqual([]);
    expect(databasesToDrop("test", existing)).toEqual([]);
    expect(databasesToDrop("", existing)).toEqual([]);
    expect(databasesToDrop("mcp_", existing)).toEqual([]);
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

  it("setzt Datenbanken, Port und Adresse, behält den Rest", () => {
    const env = parseEnv(buildPackageEnv(template, { paket: "skills", port: 3040, secret: "geheim" }));
    expect(env).toMatchObject({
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
    expect(buildPackageEnv(template, { paket: "skills", port: 3040, secret: "x" })).toContain("# Kommentar bleibt");
  });

  it("behält ein echtes AUTH_SECRET", () => {
    const own = template.replace("bitte-ersetzen", "echt");
    expect(parseEnv(buildPackageEnv(own, { paket: "skills", port: 3040, secret: "neu" })).AUTH_SECRET).toBe("echt");
  });
});

describe("Ports", () => {
  it("prüft Bereich und Platz für den E2E-Port", () => {
    expect(checkPort("3040")).toBe(3040);
    expect(checkPort("80")).toBeNull();
    expect(checkPort("65500")).toBeNull();
    expect(checkPort("30a0")).toBeNull();
  });

  it("überspringt belegte Ports und deren E2E-Ports", () => {
    const c = portCandidates([3010, 3220, 3030]);
    expect(c[0]).toBe(3040);
    expect(c).not.toContain(3000);
    expect(c).not.toContain(3020);
  });
});

describe("Pfade", () => {
  it("legt den Worktree neben das Hauptrepo", () => {
    const main = path.resolve("/repos/digital-brain");
    expect(worktreePathFor(main, "skills")).toBe(path.join(path.dirname(main), "digital-brain-skills"));
  });

  it("verweigert das Hauptrepo und fremde Branches", () => {
    expect(refuseRemoval({ mainRoot: "C:\\r\\digital-brain", worktreePath: "c:/r/digital-brain/", branch: "paket/x1", windows: true })).not.toBeNull();
    expect(refuseRemoval({ mainRoot: "C:\\r\\digital-brain", worktreePath: "C:\\r", branch: "paket/x1", windows: true })).not.toBeNull();
    expect(refuseRemoval({ mainRoot: "/r/digital-brain", worktreePath: "/r/digital-brain-x1", branch: "aufbau", windows: false })).not.toBeNull();
    expect(refuseRemoval({ mainRoot: "/r/digital-brain", worktreePath: "/r/digital-brain-x1", branch: "paket/x1", windows: false })).toBeNull();
  });

  it("prüft Testpfade für --nur", () => {
    expect(checkTestPath("tests/agent-skills.test.ts")).toBe("tests/agent-skills.test.ts");
    expect(checkTestPath(".\\tests\\git")).toBe("tests/git");
    for (const p of ["../tests", "tests/../lib", "/tests", "C:/tests", "lib/x.test.ts", "tests/a b"]) expect(checkTestPath(p)).toBeNull();
  });

  it("prüft Seitenpfade und benennt Bilder", () => {
    expect(checkPagePath("/")).toBe(true);
    expect(checkPagePath("/suche?q=test")).toBe(true);
    for (const p of ["//evil.example", "/\\evil", "http://x", "verwaltung", "/a/../b", "/a b"]) expect(checkPagePath(p)).toBe(false);
    expect(imageName("/", 390)).toBe("start_390.png");
    expect(imageName("/verwaltung/benutzer", 1440)).toBe("verwaltung-benutzer_1440.png");
  });
});

describe("Prozesse", () => {
  const wt = "C:\\Developer\\repos\\digital-brain-skilltest";
  const list = [
    { pid: 1, ppid: 0, name: "explorer.exe", commandLine: "C:\\Windows\\explorer.exe" },
    { pid: 10, ppid: 1, name: "pwsh.exe", commandLine: `pwsh -Command "cd ${wt}; node x.mjs"` },
    { pid: 11, ppid: 10, name: "node.exe", commandLine: "node abschliessen.mjs skilltest" },
    { pid: 20, ppid: 1, name: "node.exe", commandLine: `"C:\\Program Files\\nodejs\\node.exe" ${wt}\\node_modules\\tsx\\dist\\cli.mjs server.ts` },
    { pid: 21, ppid: 20, name: "node.exe", commandLine: "node c:/developer/repos/digital-brain-skilltest/node_modules/next/dist/server/lib/start-server.js" },
    { pid: 30, ppid: 1, name: "node.exe", commandLine: "node C:\\Developer\\repos\\digital-brain-skilltest2\\server.ts" },
    { pid: 31, ppid: 1, name: "node.exe", commandLine: "node C:\\Developer\\repos\\digital-brain\\server.ts" },
    { pid: 32, ppid: 1, name: "node.exe", commandLine: "node C:\\x\\digital-brain-skilltest.bak\\server.ts" },
    { pid: 33, ppid: 1, name: "System", commandLine: "" },
  ];

  it("wählt nur Prozesse mit dem ganzen Worktree-Pfad, nie sich selbst oder die aufrufende Shell", () => {
    expect(selectProcesses(list, wt, { selfPid: 11, windows: true }).map((p) => p.pid)).toEqual([20, 21]);
  });

  it("trifft das Hauptrepo nicht über einen Präfix", () => {
    expect(commandLineReferences(`node ${wt}\\server.ts`, "C:\\Developer\\repos\\digital-brain", true)).toBe(false);
    expect(commandLineReferences("node C:\\Developer\\repos\\digital-brain", "C:\\Developer\\repos\\digital-brain", true)).toBe(true);
    expect(commandLineReferences("node /r/Digital-brain-x/a", "/r/digital-brain-x", false)).toBe(false);
  });
});

describe("Ausgabe", () => {
  it("liefert nur die letzten relevanten Zeilen ohne Farben und Rauschen", () => {
    const text = [
      "> digital-brain@0.1.0 typecheck",
      "> tsc --noEmit",
      "",
      ...Array.from({ length: 40 }, (_, i) => `\u001b[31mzeile ${i}\u001b[39m`),
      " ✓ tests/ok.test.ts (3 tests) 12ms",
      "lade 10%\rlade 100%",
    ].join("\n");
    const out = excerpt(text, 30);
    expect(out).toHaveLength(30);
    expect(out[0]).toBe("zeile 11");
    expect(out.at(-1)).toBe("lade 100%");
    expect(out.join("\n")).not.toMatch(/\u001b|✓|^> /m);
  });
});

describe("Argumente", () => {
  it("trennt Schalter, Optionen und Positionen", () => {
    expect(parseArgs(["skilltest", "--port", "3040"], { options: ["--port"] })).toMatchObject({ positional: ["skilltest"], options: { "--port": "3040" } });
    expect(parseArgs(["--port=3040"], { options: ["--port"] })).toMatchObject({ options: { "--port": "3040" } });
    const r = parseArgs(["x1", "--trocken"], { flags: ["--trocken"] });
    expect("flags" in r && r.flags.has("--trocken")).toBe(true);
  });

  it("meldet Unbekanntes und fehlende Werte", () => {
    expect(parseArgs(["--force"], { flags: ["--trocken"] })).toHaveProperty("error");
    expect(parseArgs(["--port"], { options: ["--port"] })).toHaveProperty("error");
  });
});
