/**
 * Push-Spiegel: Push-Ziel in den Repo-Einstellungen auf ein lokales
 * Bare-Repo einrichten (nur dank GIT_MIRROR_ALLOW_LOCAL in der E2E-Umgebung),
 * per git ins Brain pushen, Übertragung und Status sehen; Abweichung
 * herbeiführen und alle drei Wege: Stand holen (eigener Branch ziel/main),
 * zusammenführen und zurückpushen, Brain-Stand erzwingen; Ziel nur weiter →
 * Fast-Forward ins Brain. Handy ohne Überbreite, Token nie auf der Seite.
 */
import { spawn } from "node:child_process";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { pathToFileURL } from "node:url";

import { expect, test, type Page } from "@playwright/test";

import { acceptDialogs, createProject, loginAsAdmin, uid, untilSaved } from "./support/helpers";

const TOKEN = "e2e-push-token-nie-sichtbar-0815";

const work = mkdtempSync(path.join(tmpdir(), "e2e-push-"));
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

async function gitOk(args: string[], cwd = work): Promise<string> {
  const r = await git(args, cwd);
  expect(r.code, `git ${args.join(" ")}\n${r.err}`).toBe(0);
  return r.out.trim();
}

async function commit(dir: string, file: string, content: string): Promise<string> {
  writeFileSync(path.join(dir, file), content);
  await gitOk(["add", "-A"], dir);
  await gitOk(["commit", "-q", "-m", file], dir);
  return gitOk(["rev-parse", "HEAD"], dir);
}

/** Stand eines Branches im Ziel-Repo ("" = fehlt). */
async function targetTip(bare: string, branch = "main"): Promise<string> {
  const r = await git(["--git-dir", bare, "rev-parse", "--verify", "--quiet", `refs/heads/${branch}`]);
  return r.code === 0 ? r.out.trim() : "";
}

/** Jemand schreibt direkt ans Ziel. */
async function foreignCommit(bare: string, file: string): Promise<string> {
  const dir = path.join(work, `fremd-${uid()}`);
  await gitOk(["clone", "-q", bare, dir]);
  const c = await commit(dir, file, `fremd ${file}\n`);
  await gitOk(["push", "-q", "origin", "HEAD:main"], dir);
  return c;
}

function withKey(cloneUrl: string, key: string): string {
  const u = new URL(cloneUrl);
  u.username = "git";
  u.password = key;
  return u.toString();
}

async function createKey(page: Page, projectName: string): Promise<string> {
  await page.goto("/einstellungen/api-keys");
  await page.getByLabel("Name", { exact: true }).fill(`Push ${uid()}`);
  await page.getByLabel(`Zugriff auf Projekt ${projectName}`).selectOption("WRITE");
  await page.getByRole("button", { name: "Key anlegen" }).click();
  const secret = page.getByTestId("new-api-key");
  await expect(secret).toHaveText(/^dbk_/);
  return (await secret.textContent()) ?? "";
}

/** Repo-Seite neu laden, bis der Status des Push-Ziels passt (Worker läuft getrennt). */
async function expectStatus(page: Page, repoUrl: string, status: string) {
  await expect(async () => {
    await page.goto(repoUrl);
    await expect(page.getByTestId("push-target-status")).toHaveAttribute("data-status", status, { timeout: 1000 });
  }).toPass({ timeout: 45_000 });
}

/** Holen und Erzwingen warten in der Aktion auf mehrere git-Läufe; neben einer zweiten Git-Spec reichen 10 s nicht immer. */
const GIT_ACTION = { timeout: 45_000 };

test.afterAll(() => rmSync(work, { recursive: true, force: true }));

test("Push-Ziel: einrichten, übertragen, Abweichung, Stand holen, erzwingen", async ({ page }) => {
  test.setTimeout(300_000);
  acceptDialogs(page);
  await loginAsAdmin(page);
  const project = `E2E Push ${uid()}`;
  await createProject(page, project);
  const projectUrl = page.url();

  await page.goto(`${projectUrl}/repos`);
  await page.getByLabel("Name", { exact: true }).fill("Spiegelquelle");
  await page.getByRole("button", { name: "Repo anlegen" }).click();
  await expect(page.getByTestId("repo-title")).toHaveText("Spiegelquelle");
  const cloneUrl = await page.getByTestId("clone-url").inputValue();
  const repoUrl = new URL(page.url()).pathname;
  const key = await createKey(page, project);

  // Ziel: leeres Bare-Repo
  const target = path.join(work, "ziel.git");
  mkdirSync(target);
  await gitOk(["init", "-q", "--bare", "-b", "main"], target);

  // Einrichten in den Einstellungen
  await page.goto(`${repoUrl}/einstellungen`);
  const section = page.getByTestId("push-target");
  await expect(section).toContainText("Kein Push-Ziel eingerichtet.");
  await section.getByTestId("push-target-guide").locator("summary").click();
  await expect(section.getByTestId("push-target-guide")).toContainText("Contents: Read and write");
  await section.getByLabel(/Adresse des Ziel-Repos/).fill("http://example.com/x.git");
  await section.getByRole("button", { name: "Push-Ziel einrichten" }).click();
  await expect(section.getByRole("alert")).toContainText("Nur https://-Adressen sind als Ziel erlaubt");
  await section.getByLabel(/Adresse des Ziel-Repos/).fill(pathToFileURL(target).toString());
  await section.getByLabel(/Zugriffstoken/).fill(TOKEN);
  await section.getByRole("button", { name: "Push-Ziel einrichten" }).click();
  await expect(section.getByRole("status").first()).toContainText(/Gespeichert/);

  // Per git ins Brain schreiben → Übertragung
  const wd = path.join(work, "brain");
  await gitOk(["clone", "-q", withKey(cloneUrl, key), wd]);
  const c1 = await commit(wd, "README.md", "# Spiegelquelle\n");
  await gitOk(["push", "-q", "origin", "main"], wd);
  await expect.poll(() => targetTip(target), { timeout: 45_000 }).toBe(c1);
  await expectStatus(page, repoUrl, "OK");
  await expect(page.getByTestId("push-target-ok")).toContainText(c1.slice(0, 8));
  expect(await page.content()).not.toContain(TOKEN);

  // Abweichung: fremder Commit am Ziel, neuer Commit im Brain
  const foreign = await foreignCommit(target, "fremd.txt");
  const c2 = await commit(wd, "mein.txt", "mein\n");
  await gitOk(["push", "-q", "origin", "main"], wd);
  await expect.poll(() => targetTip(target, "brain/main"), { timeout: 45_000 }).toBe(c2);
  expect(await targetTip(target)).toBe(foreign);
  await expectStatus(page, repoUrl, "DIVERGED");
  await expect(page.getByTestId("push-target-divergence")).toContainText("brain/main");
  await expect(page.getByTestId("push-target-diverged")).toContainText("Ziel weicht ab");

  // Weg 1: Stand vom Ziel holen → Branch ziel/main, zusammenführen, zurückpushen
  await page.getByRole("button", { name: "Stand vom Ziel holen" }).click();
  await expect(page.getByTestId("push-target-buttons").getByRole("status")).toContainText("ziel/main", GIT_ACTION);
  await gitOk(["fetch", "-q", "origin"], wd);
  await gitOk(["merge", "-q", "--no-edit", "origin/ziel/main"], wd);
  await gitOk(["push", "-q", "origin", "main"], wd);
  const merged = await gitOk(["rev-parse", "HEAD"], wd);
  await expect.poll(() => targetTip(target), { timeout: 45_000 }).toBe(merged);
  await expectStatus(page, repoUrl, "OK");

  // Weg 2: Brain-Stand erzwingen (nach Rückfrage)
  await foreignCommit(target, "fremd2.txt");
  const c3 = await commit(wd, "mein2.txt", "mein2\n");
  await gitOk(["push", "-q", "origin", "main"], wd);
  await expectStatus(page, repoUrl, "DIVERGED");
  await page.getByRole("button", { name: "Brain-Stand erzwingen" }).click();
  // Nach Erfolg verschwindet der Knopf (Ziel weicht nicht mehr ab); der Stand zeigt das Ergebnis.
  await expect(page.getByTestId("push-target-status")).toHaveAttribute("data-status", "OK", GIT_ACTION);
  await expect(page.getByTestId("push-target-ok")).toContainText(c3.slice(0, 8));
  expect(await targetTip(target)).toBe(c3);

  // Weg 3: Ziel nur weiter → „Jetzt übertragen“ erkennt es, Stand holen zieht nach
  const ahead = await foreignCommit(target, "neu.txt");
  await page.goto(repoUrl);
  // expectStatus lädt die Seite sofort neu und bräche den Auftrag sonst ab.
  await untilSaved(page, () => page.getByRole("button", { name: "Jetzt übertragen" }).click());
  await expectStatus(page, repoUrl, "BEHIND");
  await page.getByRole("button", { name: "Stand vom Ziel holen" }).click();
  await expect(page.getByTestId("push-target-buttons").getByRole("status")).toContainText("nachgezogen", GIT_ACTION);
  await expectStatus(page, repoUrl, "OK");
  await expect(page.getByTestId("push-target-ok")).toContainText(ahead.slice(0, 8));

  // Handy: keine Überbreite auf Repo-Seite und Einstellungen
  await page.setViewportSize({ width: 375, height: 800 });
  for (const url of [repoUrl, `${repoUrl}/einstellungen`]) {
    await page.goto(url);
    await expect(page.getByTestId(url.endsWith("einstellungen") ? "push-target" : "push-target-status")).toBeVisible();
    const m = await page.evaluate(() => ({ sw: document.documentElement.scrollWidth, cw: document.documentElement.clientWidth }));
    expect(m.sw, `${url}: scrollWidth ${m.sw} > clientWidth ${m.cw}`).toBeLessThanOrEqual(m.cw);
    expect(await page.content()).not.toContain(TOKEN);
  }

  // Entfernen
  await page.setViewportSize({ width: 1280, height: 800 });
  await page.goto(`${repoUrl}/einstellungen`);
  await page.getByRole("button", { name: "Push-Ziel entfernen" }).click();
  await expect(page.getByTestId("push-target")).toContainText("Kein Push-Ziel eingerichtet.");
});
