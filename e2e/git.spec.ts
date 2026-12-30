/**
 * Git: Repo in der UI anlegen, mit echtem git-Client und API-Key klonen und
 * pushen, Inhalt in der UI sehen, Rechte (Lese-Key, fremder Key, falsches
 * Passwort), Spiegel (lokale Quelle — nur dank GIT_MIRROR_ALLOW_LOCAL in der
 * E2E-Umgebung), Push auf Spiegel abgelehnt, Suche findet Code.
 */
import { spawn } from "node:child_process";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { pathToFileURL } from "node:url";

import { expect, test, type Page } from "@playwright/test";

import { createProject, loginAsAdmin, uid } from "./support/helpers";

const work = mkdtempSync(path.join(tmpdir(), "e2e-git-"));
const home = path.join(work, "home");
mkdirSync(home, { recursive: true });
writeFileSync(path.join(home, ".gitconfig"), "[user]\n\tname = E2E\n\temail = e2e@example.invalid\n[init]\n\tdefaultBranch = main\n[core]\n\tautocrlf = false\n");
const env = {
  PATH: process.env.PATH,
  Path: process.env.Path,
  SystemRoot: process.env.SystemRoot,
  TEMP: process.env.TEMP,
  TMP: process.env.TMP,
  HOME: home,
  USERPROFILE: home,
  GIT_CONFIG_NOSYSTEM: "1",
  GIT_CONFIG_GLOBAL: path.join(home, ".gitconfig"),
  GIT_TERMINAL_PROMPT: "0",
  GCM_INTERACTIVE: "never",
} as unknown as NodeJS.ProcessEnv;

function git(args: string[], cwd = work): Promise<{ code: number | null; out: string; err: string }> {
  return new Promise((resolve, reject) => {
    const child = spawn("git", args, { cwd, env });
    let out = "";
    let err = "";
    child.stdout.on("data", (d: Buffer) => (out += d.toString()));
    child.stderr.on("data", (d: Buffer) => (err += d.toString()));
    child.on("error", reject);
    child.on("close", (code) => resolve({ code, out, err }));
  });
}

async function gitOk(args: string[], cwd = work) {
  const r = await git(args, cwd);
  expect(r.code, `git ${args.join(" ")}\n${r.err}`).toBe(0);
  return r;
}

function write(dir: string, file: string, content: string | Buffer) {
  const p = path.join(dir, file);
  mkdirSync(path.dirname(p), { recursive: true });
  writeFileSync(p, content);
}

/** Clone-URL mit Key als Passwort (Benutzername beliebig). */
function withKey(cloneUrl: string, key: string): string {
  const u = new URL(cloneUrl);
  u.username = "git";
  u.password = key;
  return u.toString();
}

async function createKey(page: Page, projectName: string, access: "READ" | "WRITE"): Promise<string> {
  await page.goto("/einstellungen/api-keys");
  await page.getByLabel("Name").fill(`Git ${access} ${uid()}`);
  await page.getByLabel(`Zugriff auf Projekt ${projectName}`).selectOption(access);
  await page.getByRole("button", { name: "Key anlegen" }).click();
  const secret = page.getByTestId("new-api-key");
  await expect(secret).toHaveText(/^dbk_/);
  return (await secret.textContent()) ?? "";
}

test.afterAll(() => rmSync(work, { recursive: true, force: true }));

test("Eigenes Repo: anlegen, klonen, pushen, ansehen, Rechte, Suche", async ({ page }) => {
  test.setTimeout(240_000);
  await loginAsAdmin(page);
  const project = `E2E Git ${uid()}`;
  await createProject(page, project);
  const projectUrl = page.url();
  const other = `E2E Git fremd ${uid()}`;
  await createProject(page, other);

  // Repo in der UI anlegen
  await page.goto(`${projectUrl}/repos`);
  await page.getByLabel("Name", { exact: true }).fill("Rechenwerk");
  await page.getByRole("button", { name: "Repo anlegen" }).click();
  await expect(page.getByTestId("repo-title")).toHaveText("Rechenwerk");
  await expect(page.getByTestId("repo-empty")).toContainText("git push -u origin main");
  const cloneUrl = await page.getByTestId("clone-url").inputValue();
  expect(cloneUrl).toMatch(/\/git\/.+\/rechenwerk\.git$/);

  const writeKey = await createKey(page, project, "WRITE");
  const readKey = await createKey(page, project, "READ");
  const foreignKey = await createKey(page, other, "WRITE");

  // Klonen, committen, pushen (mit Schreib-Key)
  const wd = path.join(work, "rechenwerk");
  await gitOk(["clone", "-q", withKey(cloneUrl, writeKey), wd]);
  write(wd, "README.md", "# Rechenwerk\n\nWerkzeuge rund um **Steuern**.\n");
  write(
    wd,
    "src/steuer.ts",
    [
      "// Hilfsfunktionen",
      ...Array.from({ length: 30 }, (_, i) => `export const konstante${i} = ${i};`),
      "",
      "/** Bruttobetrag aus Nettobetrag mit Umsatzsteuer. */",
      "export function bruttoAusNetto(netto: number, satz = 0.19): number {",
      "  return Math.round(netto * (1 + satz) * 100) / 100;",
      "}",
    ].join("\n"),
  );
  await gitOk(["add", "-A"], wd);
  await gitOk(["commit", "-q", "-m", "Erste Fassung"], wd);
  await gitOk(["push", "-q", "origin", "main"], wd);

  // In der UI sehen
  await page.goto(cloneUrl.replace(/.*\/git\/([^/]+)\/([^/]+)\.git$/, "/projekte/$1/repos/$2"));
  await expect(page.getByTestId("tree")).toContainText("src/");
  await expect(page.getByTestId("readme")).toContainText("Werkzeuge rund um");
  await expect(page.getByTestId("last-commit")).toContainText("Erste Fassung");
  await page.getByTestId("tree").getByRole("link", { name: "src/" }).click();
  await page.getByTestId("tree").getByRole("link", { name: "steuer.ts" }).click();
  await expect(page.getByTestId("code-view")).toContainText("bruttoAusNetto");
  await expect(page.getByTestId("code-view")).toHaveAttribute("data-highlighted", "1");
  await page.getByRole("link", { name: "Verlauf", exact: true }).click();
  await page.getByTestId("commit-row").first().getByRole("link").click();
  await expect(page.getByTestId("commit-subject")).toHaveText("Erste Fassung");
  await expect(page.getByTestId("commit-files")).toContainText("src/steuer.ts");

  // Lese-Key: klonen ja, pushen nein
  const rd = path.join(work, "lesen");
  await gitOk(["clone", "-q", withKey(cloneUrl, readKey), rd]);
  write(rd, "x.txt", "x\n");
  await gitOk(["add", "-A"], rd);
  await gitOk(["commit", "-q", "-m", "darf nicht"], rd);
  const denied = await git(["push", "-q", "origin", "main"], rd);
  expect(denied.code).not.toBe(0);
  expect(denied.err).toContain("Kein Schreibrecht");

  // Key ohne Scope auf dieses Projekt → nicht gefunden; falsches Passwort → 401
  const foreign = await git(["clone", "-q", withKey(cloneUrl, foreignKey), path.join(work, "fremd")]);
  expect(foreign.code).not.toBe(0);
  expect(foreign.err).toMatch(/not found|404/i);
  const wrong = await git(["clone", "-q", withKey(cloneUrl, "dbk_000000000000_falsch"), path.join(work, "falsch")]);
  expect(wrong.code).not.toBe(0);
  expect(wrong.err).toMatch(/Authentication failed|401/i);
  const anon = await page.request.get(`${new URL(cloneUrl).pathname}/info/refs?service=git-upload-pack`);
  expect(anon.status()).toBe(401);
  expect(anon.headers()["www-authenticate"]).toMatch(/^Basic/);

  // Suche findet Code aus dem Repo (nach dem Index-Job des Pushs)
  // Der Suchindex steht in den Repo-Einstellungen (Hauptansicht nur Hinweis bei Warten/Fehler).
  await page.goto(cloneUrl.replace(/.*\/git\/([^/]+)\/([^/]+)\.git$/, "/projekte/$1/repos/$2/einstellungen"));
  await expect(page.getByTestId("repo-index").getByTestId("index-status")).toHaveAttribute("data-state", "INDEXED", { timeout: 120_000 });
  // Neuaufbau: läuft über den Worker durch, danach findet die Suche weiter alles.
  const rebuild = page.getByTestId("repo-index");
  await rebuild.getByRole("button", { name: "Index neu aufbauen" }).click();
  await expect(rebuild).toContainText("Index wird neu aufgebaut.");
  await expect(rebuild.getByTestId("index-status")).toHaveAttribute("data-state", "INDEXED", { timeout: 120_000 });
  await page.goto(`/suche?q=${encodeURIComponent("bruttoAusNetto Umsatzsteuer")}&typ=REPO`);
  const hit = page.getByTestId("search-hit").first();
  await expect(hit.getByTestId("search-hit-title")).toHaveText("Rechenwerk: src/steuer.ts");
  await expect(hit).toContainText(/Zeilen? \d+/);
  await hit.getByTestId("search-hit-title").click();
  await expect(page).toHaveURL(/\/datei\/src\/steuer\.ts\?zeilen=\d+(-\d+)?#L\d+$/);
  await expect(page.locator("tr.hl").first()).toBeVisible();
});

test("Spiegel: lokale Quelle abholen, ansehen, Push abgelehnt", async ({ page }) => {
  test.setTimeout(180_000);
  await loginAsAdmin(page);
  const project = `E2E Spiegel ${uid()}`;
  await createProject(page, project);
  const projectUrl = page.url();

  // Quelle (lokales Repo; https-/SSRF-Prüfung ist nur in der E2E-Umgebung gelockert)
  const src = path.join(work, "quelle");
  mkdirSync(src, { recursive: true });
  await gitOk(["init", "-q"], src);
  write(src, "lib/hallo.py", "def hallo():\n    return 'Welt'\n");
  await gitOk(["add", "-A"], src);
  await gitOk(["commit", "-q", "-m", "Quelle eins"], src);

  await page.goto(`${projectUrl}/repos`);
  await page.getByLabel("Spiegel eines externen Repos (nur lesen)").check();
  await page.getByLabel("Name", { exact: true }).fill("Fremdcode");
  await page.getByLabel("Quell-URL (nur https://)").fill(pathToFileURL(src).toString());
  await page.getByRole("button", { name: "Repo anlegen" }).click();
  await expect(page.getByTestId("repo-title")).toHaveText("Fremdcode");
  await expect(page.getByTestId("repo-kind")).toHaveText("Spiegel");
  // Erster Abruf läuft im Worker; die Seite lädt sich neu, solange er läuft.
  await expect(page.getByTestId("tree")).toContainText("lib/", { timeout: 60_000 });
  await expect(page.getByTestId("mirror-status")).toContainText("zuletzt abgeholt");

  // Neuer Commit in der Quelle → „Jetzt abholen“
  write(src, "lib/neu.py", "NEU = True\n");
  await gitOk(["add", "-A"], src);
  await gitOk(["commit", "-q", "-m", "Quelle zwei"], src);
  await page.getByRole("button", { name: "Jetzt abholen" }).click();
  await expect(page.getByTestId("last-commit")).toContainText("Quelle zwei", { timeout: 60_000 });

  // Push auf den Spiegel wird abgelehnt
  const key = await createKey(page, project, "WRITE");
  await page.goto(`${projectUrl}/repos`);
  const cloneUrl = await page.getByTestId("repo-row-fremdcode").getByRole("textbox").inputValue();
  const wd = path.join(work, "spiegel-klon");
  await gitOk(["clone", "-q", withKey(cloneUrl, key), wd]);
  write(wd, "x.txt", "x\n");
  await gitOk(["add", "-A"], wd);
  await gitOk(["commit", "-q", "-m", "x"], wd);
  const rejected = await git(["push", "-q", "origin", "main"], wd);
  expect(rejected.code).not.toBe(0);
  expect(rejected.err).toContain("Spiegel");
});
