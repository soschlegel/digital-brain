#!/usr/bin/env node
// E2E-Lauf mit EINEM Befehl (plattformunabhängig, auch Windows):
//
//   npm run test:e2e [-- --rebuild | --no-build] [Playwright-Argumente]
//
//  1. E2E-Datenbank frisch anlegen (E2E_DATABASE_NAME, Standard
//     digitalbrain_e2e, auf dem Server aus DATABASE_URL) und migrieren,
//     Admin anlegen (E2E_ADMIN_EMAIL, Standard e2e-admin@example.test)
//  2. Produktions-Build nach .next-e2e — nur wenn Quellen neuer sind
//  3. eigenen Server auf E2E_PORT (Standard 3200) mit Dev-Login starten,
//     dazu einen Worker (Indexierung für Suche-Specs) auf derselben Datenbank
//  4. Playwright ausführen, Server und Worker beenden
//
// Name und Port per Umgebungsvariable überschreibbar, damit parallele
// Worktrees nicht kollidieren. Der Name MUSS auf _e2e oder _test enden —
// sonst bricht das Skript ab (Schutz vor dem Löschen echter Daten).
import { spawn, spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, readdirSync, rmSync, statSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

import pg from "pg";

import { startGithubFake } from "./github-fake.mjs";
import { startGoogleFake } from "./google-calendar-fake.mjs";
import { E2E_MAIL_PASSWORD, E2E_MAIL_PASSWORD2, E2E_MAIL_USER, E2E_MAIL_USER2, E2E_NOSELECT, e2eMailboxes, e2eMailboxes2, startImapFake } from "./imap-fake.mjs";
import { startLinkTargetFake } from "./link-target-fake.mjs";
import { startPushFake } from "./push-fake.mjs";
import { startYoutubeFake } from "./youtube-fake.mjs";
import { FAKE_MODEL, startLlmFake } from "./llm-fake.mjs";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
process.chdir(root);
if (existsSync(".env")) process.loadEnvFile(".env");

const OWN = new Set(["--rebuild", "--no-build"]);
const argv = process.argv.slice(2);
const own = new Set(argv.filter((a) => OWN.has(a)));
const pwArgs = argv.filter((a) => !OWN.has(a));

const PORT = process.env.E2E_PORT || "3200";
const DB_NAME = process.env.E2E_DATABASE_NAME || "digitalbrain_e2e";
const ADMIN = process.env.E2E_ADMIN_EMAIL || "e2e-admin@example.test";
const DIST = ".next-e2e";
if (!/^[a-z0-9_]+_(e2e|test)$/.test(DB_NAME)) {
  console.error(`[e2e] E2E_DATABASE_NAME muss auf _e2e oder _test enden (ist: ${DB_NAME}).`);
  process.exit(1);
}
const base = new URL(process.env.DATABASE_URL || "postgresql://digitalbrain:digitalbrain@localhost:5433/digitalbrain");
const dbUrl = new URL(base);
dbUrl.pathname = `/${DB_NAME}`;
const adminUrl = new URL(base);
adminUrl.pathname = "/postgres";

const serverEnv = {
  ...process.env,
  NODE_ENV: "production",
  PORT,
  HOSTNAME: "localhost",
  NEXT_DIST_DIR: DIST,
  DATABASE_URL: dbUrl.toString(),
  AUTH_URL: `http://localhost:${PORT}`,
  AUTH_SECRET: process.env.AUTH_SECRET || "e2e-nur-fuer-tests-e2e-nur-fuer-tests",
  AUTH_TRUST_HOST: "true",
  ENABLE_DEV_LOGIN: "true",
  E2E_PRODUCTION_DEV_LOGIN: "e2e-only",
  // Anmeldeseite ohne OAuth-Knöpfe: die Tests nutzen nur den Dev-Login.
  AUTH_GITHUB_ID: "",
  AUTH_GOOGLE_ID: "",
  DATA_DIR: join(root, "data", `${DB_NAME}-files`),
  INITIAL_ADMIN_EMAIL: ADMIN,
  // Git-Spiegel dürfen in der E2E-Umgebung lokale Quellen (file://) nutzen —
  // wirkt nur zusammen mit einer *_e2e/*_test-Datenbank (lib/git/mirror-url.ts).
  GIT_MIRROR_ALLOW_LOCAL: "e2e-only",
  // CSP-Verstöße der Seiten an /api/csp-report melden; der Server schreibt
  // sie als "[csp] …" ins Log, das Skript zählt sie und lässt den Lauf scheitern.
  CSP_REPORT: "log",
  // KI-Zusammenfassungen ohne lange Ruhezeit (lib/llm/summary.ts), damit e2e/llm.spec.ts nicht warten muss.
  LLM_SUMMARY_DELAY_SECONDS: "1",
  // Push-Ziel ohne 20 s Ruhezeit (lib/git/push-mirror.ts), damit e2e/push-spiegel.spec.ts nicht warten muss.
  GIT_PUSH_MIRROR_DELAY_SECONDS: "1",
};

function log(msg) {
  console.log(`[e2e] ${msg}`);
}

function run(cmd, args, env = serverEnv) {
  const r = spawnSync(cmd, args, { stdio: "inherit", env, cwd: root });
  if (r.status !== 0) {
    console.error(`[e2e] Fehlgeschlagen: ${[cmd, ...args].join(" ")}`);
    process.exit(r.status ?? 1);
  }
}

const node = process.execPath;
const bin = (p) => join(root, "node_modules", ...p.split("/"));

// 1. Datenbank frisch
log(`Datenbank ${DB_NAME} frisch anlegen…`);
{
  const c = new pg.Client({ connectionString: adminUrl.toString() });
  await c.connect();
  await c.query(`DROP DATABASE IF EXISTS "${DB_NAME}" WITH (FORCE)`);
  await c.query(`CREATE DATABASE "${DB_NAME}"`);
  await c.end();
}
run(node, [bin("prisma/build/index.js"), "migrate", "deploy"], { ...serverEnv, PRISMA_HIDE_UPDATE_MESSAGE: "1" });
run(node, [bin("tsx/dist/cli.mjs"), "prisma/seed.ts"]);

// 2. Build bei Bedarf
function newest(paths) {
  let max = 0;
  const walk = (p) => {
    if (!existsSync(p)) return;
    const s = statSync(p);
    if (s.isDirectory()) for (const e of readdirSync(p)) walk(join(p, e));
    else max = Math.max(max, s.mtimeMs);
  };
  paths.forEach(walk);
  return max;
}
const sources = ["app", "components", "lib", "worker", "server.ts", "proxy.ts", "next.config.mjs", "tailwind.config.ts", "package-lock.json", "prisma/schema.prisma"];
const buildId = join(DIST, "BUILD_ID");
const builtAt = existsSync(buildId) ? statSync(buildId).mtimeMs : 0;
const stale = builtAt === 0 || newest(sources) > builtAt;
if (own.has("--rebuild") || (stale && !own.has("--no-build"))) {
  log("Produktions-Build nach .next-e2e…");
  run(node, [bin("next/dist/bin/next"), "build"]);
} else {
  log("Build ist aktuell.");
}
run(node, ["scripts/build-server.mjs"]);

// 3. Server
// Schein-Server für Google Kalender (Weg 2) auf einem freien Port; die App
// nutzt ihn nur mit dieser *_e2e-Datenbank (lib/calendar/google/config.ts).
const googleFake = await startGoogleFake();
serverEnv.GOOGLE_CALENDAR_TEST_BASE_URL = googleFake.url;
log(`Google-Schein-Server auf ${googleFake.url}`);
// Lokale Zielseiten für „Links abrufen“: genau dieser Ursprung ist für den
// Abruf freigegeben, nur mit dieser *_e2e-Datenbank (lib/bookmarks/fetch-http.ts).
const linkFake = await startLinkTargetFake();
serverEnv.BOOKMARK_FETCH_TEST_ORIGIN = linkFake.url;
log(`Link-Zielseiten auf ${linkFake.url}`);
// Schein-YouTube für Untertitel an Links: ersetzt www.youtube.com, nur mit
// dieser *_e2e-Datenbank (lib/bookmarks/youtube-fetch.ts).
const youtubeFake = await startYoutubeFake();
serverEnv.YOUTUBE_TEST_ORIGIN = youtubeFake.url;
log(`YouTube (Schein) auf ${youtubeFake.url}`);
// Schein-Push-Dienst für Erinnerungen: nur dieser Ursprung ist für Push-Abos
// freigegeben, nur mit dieser *_e2e-Datenbank (lib/push/hosts.ts).
const pushFake = await startPushFake();
serverEnv.PUSH_TEST_ORIGIN = pushFake.url;
log(`Push-Dienst (Schein) auf ${pushFake.url}`);
// Schein-Server für KI-Endpunkte (beide Schnittstellen); lokale Adressen sind
// für KI-Endpunkte ohnehin erlaubt, eine Test-Ausnahme braucht es nicht.
const llmFake = await startLlmFake();
log(`KI-Schein-Server auf ${llmFake.url}`);
// Transkription: Schein-Programme statt ffmpeg/ffprobe/whisper.cpp
// (scripts/media-fake/, über die Pfad-Variablen) und ein Schein-Modellspeicher
// auf dem KI-Schein-Server — die Modell-Ausnahme wirkt nur mit dieser *_e2e-Datenbank.
serverEnv.FFMPEG_BIN = join(root, "scripts", "media-fake", "ffmpeg.mjs");
serverEnv.FFPROBE_BIN = join(root, "scripts", "media-fake", "ffprobe.mjs");
serverEnv.WHISPER_CPP_BIN = join(root, "scripts", "media-fake", "whisper.mjs");
// Lange genug, dass e2e/transkription.spec.ts währenddessen einen anderen Job beobachten kann.
serverEnv.TRANSCRIBE_TEST_WHISPER_DELAY_MS = "8000";
// Bildlauf für die Hilfe: glaubwürdiger Beispieltext statt des Testtexts.
if (pwArgs.some((a) => a.includes("playwright.doku.config"))) serverEnv.TRANSCRIBE_TEST_WHISPER_TEXT = "doku";
serverEnv.TRANSCRIPTION_MODEL_TEST_ORIGIN = llmFake.url;
serverEnv.TRANSCRIPTION_MODEL_TEST_SHA256 = createHash("sha256").update(FAKE_MODEL).digest("hex");
serverEnv.TRANSCRIPTION_MODEL_TEST_BYTES = String(FAKE_MODEL.length);
// Texterkennung: Schein-Programme statt tesseract/pdftoppm (scripts/ocr-fake/).
serverEnv.TESSERACT_BIN = join(root, "scripts", "ocr-fake", "tesseract.mjs");
serverEnv.PDFTOPPM_BIN = join(root, "scripts", "ocr-fake", "pdftoppm.mjs");
// Sicherung nach GitHub: Schein-API und lokale Bare-Repos statt github.com —
// beides wirkt nur mit dieser *_e2e-Datenbank (lib/github-backup/config.ts).
const githubFake = await startGithubFake();
const githubRemotes = join(root, "data", `${DB_NAME}-github-remotes`);
rmSync(githubRemotes, { recursive: true, force: true });
mkdirSync(githubRemotes, { recursive: true });
serverEnv.GITHUB_BACKUP_TEST_API_URL = githubFake.url;
serverEnv.GITHUB_BACKUP_TEST_GIT_ROOT = githubRemotes;
log(`GitHub-Schein-API auf ${githubFake.url}, Ziel-Repos unter ${githubRemotes}`);
// Schein-IMAP-Server für den Posteingang (TLS mit eigenem Zertifikat): genau
// dieser Ursprung und dieses Zertifikat sind freigegeben, nur mit dieser
// *_e2e-Datenbank (lib/mail/target.ts).
const imapFake = await startImapFake({ users: { [E2E_MAIL_USER]: { password: E2E_MAIL_PASSWORD, mailboxes: e2eMailboxes() }, [E2E_MAIL_USER2]: { password: E2E_MAIL_PASSWORD2, mailboxes: e2eMailboxes2() } }, noselect: E2E_NOSELECT });
serverEnv.MAIL_IMAP_TEST_ORIGIN = imapFake.origin;
serverEnv.MAIL_IMAP_TEST_CA = imapFake.ca;
log(`IMAP-Schein-Server auf ${imapFake.origin}`);
mkdirSync(serverEnv.DATA_DIR, { recursive: true });
// Die Datenbank ist frisch, ihre Kennung also neu: Die Kennungsdatei des
// letzten Laufs passt nicht mehr (Aufräumen bliebe gesperrt) — der Ordner
// gehört ab jetzt dieser Datenbank (lib/maintenance/instance.ts).
rmSync(join(serverEnv.DATA_DIR, ".digitalbrain-instance"), { force: true });
// Läuft auf dem Port schon etwas (z. B. ein hängengebliebener Server eines
// abgebrochenen Laufs), würden die Tests gegen den falschen Server laufen.
if (await fetch(`http://localhost:${PORT}/api/health`, { signal: AbortSignal.timeout(2000) }).then(() => true, () => false)) {
  console.error(`[e2e] Port ${PORT} ist schon belegt — anderen Server beenden oder E2E_PORT ändern.`);
  process.exit(1);
}
log(`Server auf Port ${PORT} starten…`);
const server = spawn(node, ["dist/server.js"], { env: serverEnv, cwd: root, stdio: ["ignore", "pipe", "pipe"] });
server.stdout.on("data", (d) => process.env.E2E_VERBOSE && process.stdout.write(`[server] ${d}`));
const cspViolations = new Map();
let expectedCsp = 0;
server.stderr.on("data", (d) => {
  process.stderr.write(`[server] ${d}`);
  for (const line of String(d).split("\n")) {
    const m = /\[csp\] (.*)$/.exec(line.trim());
    if (!m) continue;
    // Absichtlicher Verstoß aus e2e/sicherheit.spec.ts zählt nicht; die
    // CDN-Ausweichadressen der Excalidraw-Schriften blockiert die CSP gewollt
    // (lib/csp.ts) — gezählt, aber nicht als Fehler.
    if (m[1].includes("csp-probe")) continue;
    // Ebenso gewollt: eval-Proben (zod, Emscripten) im Grafik-Editor und in
    // der Grafik-Übersicht (dort zeichnet der Browser fehlende Vorschauen).
    if (/^font-src blockiert https:\/\/esm\.sh\/@excalidraw\//.test(m[1])) expectedCsp++;
    else if (/^script-src blockiert eval auf \S+\/grafiken(?:\/[^/\s]+)? /.test(m[1])) expectedCsp++;
    // e2e/html-vorschau.spec.ts lenkt den Rahmen auf eine App-Seite; der Browser
    // meldet davon nur die Herkunft, deshalb genau diese Zeile.
    else if (m[1] === `frame-ancestors blockiert http://localhost:${PORT}/ auf http://localhost:${PORT}/`) expectedCsp++;
    else cspViolations.set(m[1], (cspViolations.get(m[1]) ?? 0) + 1);
  }
});

// Worker (Indexierung): gleiche Umgebung, kurzer Abfragetakt. Ausgabe nur mit E2E_VERBOSE.
log("Worker starten…");
const worker = spawn(node, ["dist/worker.js"], {
  env: { ...serverEnv, WORKER_POLL_MS: "500" },
  cwd: root,
  stdio: ["ignore", "pipe", "pipe"],
});
worker.stdout.on("data", (d) => process.env.E2E_VERBOSE && process.stdout.write(`[worker] ${d}`));
worker.stderr.on("data", (d) => process.stderr.write(`[worker] ${d}`));

function stopChild(child) {
  if (child.exitCode !== null || child.signalCode !== null) return;
  if (process.platform === "win32") spawnSync("taskkill", ["/pid", String(child.pid), "/T", "/F"], { stdio: "ignore" });
  else child.kill("SIGTERM");
}
function stopServer() {
  stopChild(server);
  stopChild(worker);
  void googleFake.close();
  void linkFake.close();
  void youtubeFake.close();
  void pushFake.close();
  void llmFake.close();
  void githubFake.close();
  void imapFake.close();
}
for (const sig of ["SIGINT", "SIGTERM"]) {
  process.on(sig, () => {
    stopServer();
    process.exit(130);
  });
}

let ready = false;
for (let i = 0; i < 120 && server.exitCode === null; i++) {
  try {
    const res = await fetch(`http://localhost:${PORT}/api/health`, { signal: AbortSignal.timeout(3000) });
    if (res.ok) {
      ready = true;
      break;
    }
  } catch {
    // noch nicht bereit
  }
  await new Promise((r) => setTimeout(r, 500));
}
if (!ready) {
  console.error(`[e2e] Server auf Port ${PORT} kam nicht hoch.`);
  stopServer();
  process.exit(1);
}

// 4. Playwright
const t0 = Date.now();
// Asynchron: Während Playwright läuft, muss dieser Prozess die Ausgaben von
// Server und Worker weiter abholen. Unter Windows schreibt Node synchron in
// Pipes — ein voller, nicht geleerter Puffer ließe den Server hängen.
const pw = await new Promise((resolve) => {
  const child = spawn(node, [bin("@playwright/test/cli.js"), "test", ...pwArgs], {
    stdio: "inherit",
    cwd: root,
    env: { ...process.env, E2E_PORT: PORT, E2E_ADMIN_EMAIL: ADMIN, GOOGLE_FAKE_URL: googleFake.url, LINK_TARGET_URL: linkFake.url, PUSH_FAKE_URL: pushFake.url, LLM_FAKE_URL: llmFake.url, GITHUB_FAKE_GIT_ROOT: githubRemotes, IMAP_FAKE_ORIGIN: imapFake.origin },
  });
  child.on("exit", (code) => resolve({ status: code ?? 1 }));
});
// Späte Berichte (Browser schickt sie gebündelt) noch abwarten.
await new Promise((r) => setTimeout(r, 1500));
stopServer();
log(`Playwright fertig nach ${((Date.now() - t0) / 1000).toFixed(0)} s, Exit ${pw.status}. Server und Worker beendet.`);
if (cspViolations.size > 0) {
  console.error(`[e2e] ${[...cspViolations.values()].reduce((a, b) => a + b, 0)} CSP-Verstöße (${cspViolations.size} verschiedene):`);
  for (const [v, n] of cspViolations) console.error(`[e2e]   ${n}× ${v}`);
  process.exit(pw.status || 1);
}
log(`Keine unerwarteten CSP-Verstöße gemeldet (${expectedCsp} gewollt blockiert: Excalidraw-CDN-Schriften, eval-Proben im Grafik-Editor, HTML-Vorschau).`);
process.exit(pw.status ?? 1);
