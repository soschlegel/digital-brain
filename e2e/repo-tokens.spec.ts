/**
 * Zugriffstokens eines Repos: in den Repo-Einstellungen anlegen, Token und
 * Clone-Befehl einmalig sehen, mit dem Token per git klonen und pushen,
 * danach nicht mehr im Klartext sichtbar; widerrufen (Rückfrage) → git
 * scheitert. Handy ohne Überbreite. Löschen: aktives Token sofort ungültig,
 * Eintrag weg; widerrufenes verschwindet aus der Liste; „Alle beendeten
 * löschen“ lässt aktive stehen.
 */
import { spawn } from "node:child_process";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";

import { expect, test } from "@playwright/test";

import { acceptDialogs, createProject, loginAsAdmin, uid } from "./support/helpers";

const work = mkdtempSync(path.join(tmpdir(), "e2e-repo-token-"));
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

function git(args: string[], cwd = work): Promise<{ code: number | null; err: string }> {
  return new Promise((resolve, reject) => {
    const child = spawn("git", args, { cwd, env });
    let err = "";
    child.stdout.resume();
    child.stderr.on("data", (d: Buffer) => (err += d.toString()));
    child.on("error", reject);
    child.on("close", (code) => resolve({ code, err }));
  });
}

function withToken(cloneUrl: string, token: string): string {
  const u = new URL(cloneUrl);
  u.username = "token";
  u.password = token;
  return u.toString();
}

test.afterAll(() => rmSync(work, { recursive: true, force: true }));

test("Zugriffstoken: anlegen, einmal anzeigen, klonen und pushen, widerrufen", async ({ page }) => {
  test.setTimeout(120_000);
  acceptDialogs(page);
  await loginAsAdmin(page);
  const project = `E2E Token ${uid()}`;
  await createProject(page, project);
  const projectUrl = page.url();

  await page.goto(`${projectUrl}/repos`);
  await page.getByLabel("Name", { exact: true }).fill("Tokenrepo");
  await page.getByRole("button", { name: "Repo anlegen" }).click();
  await expect(page.getByTestId("repo-title")).toHaveText("Tokenrepo");
  const cloneUrl = await page.getByTestId("clone-url").inputValue();

  // Hinweis bei der Clone-Adresse führt zum Abschnitt
  await page.getByTestId("repo-token-link").click();
  const section = page.getByTestId("repo-tokens");
  await expect(section).toBeVisible();
  await expect(section).toContainText("Noch keine Tokens");

  // Anlegen: Schreib-Token, 7 Tage
  await section.getByLabel("Name", { exact: true }).fill("Cloud-Sitzung");
  await section.getByLabel("Recht").selectOption("WRITE");
  await section.getByLabel("Gültig").selectOption("7");
  await section.getByRole("button", { name: "Token anlegen" }).click();
  const secretEl = section.getByTestId("new-repo-token");
  await expect(secretEl).toHaveText(/^dbr_[A-Za-z0-9_-]{48}$/);
  const secret = (await secretEl.textContent()) ?? "";
  await expect(section.getByTestId("new-repo-token-command")).toContainText(`token:${secret}@`);
  const row = section.getByTestId("repo-token-Cloud-Sitzung");
  await expect(row).toHaveAttribute("data-state", "active");
  await expect(row).toContainText("Lesen und Schreiben");

  // Mit dem Token klonen und pushen
  const dir = path.join(work, "klon");
  expect((await git(["clone", "-q", withToken(cloneUrl, secret), dir])).code).toBe(0);
  writeFileSync(path.join(dir, "hallo.txt"), "Hallo\n");
  expect((await git(["add", "-A"], dir)).code).toBe(0);
  expect((await git(["commit", "-q", "-m", "Hallo"], dir)).code).toBe(0);
  const pushed = await git(["push", "-q", "origin", "main"], dir);
  expect(pushed.code, pushed.err).toBe(0);

  // Nach dem Neuladen: kein Klartext mehr, zuletzt genutzt gesetzt
  await page.reload();
  await expect(page.getByTestId("new-repo-token")).toHaveCount(0);
  expect(await page.content()).not.toContain(secret);
  await expect(page.getByTestId("repo-token-Cloud-Sitzung")).not.toContainText("zuletzt genutzt —");

  // Widerrufen (Rückfrage wird angenommen) → git scheitert
  await page.getByTestId("repo-token-Cloud-Sitzung").getByRole("button", { name: "Widerrufen" }).click();
  await expect(page.getByTestId("repo-token-Cloud-Sitzung")).toHaveAttribute("data-state", "revoked");
  const denied = await git(["fetch", "-q", "origin"], dir);
  expect(denied.code).not.toBe(0);

  // Handy: keine Überbreite
  await page.setViewportSize({ width: 375, height: 800 });
  await page.reload();
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
  expect(overflow).toBeLessThanOrEqual(1);
});

test("Zugriffstoken löschen: aktives sofort ungültig, Eintrag weg; widerrufenes aus der Liste entfernen", async ({ page }) => {
  test.setTimeout(120_000);
  acceptDialogs(page);
  await loginAsAdmin(page);
  const project = `E2E Token löschen ${uid()}`;
  await createProject(page, project);
  const projectUrl = page.url();

  await page.goto(`${projectUrl}/repos`);
  await page.getByLabel("Name", { exact: true }).fill("Loeschrepo");
  await page.getByRole("button", { name: "Repo anlegen" }).click();
  await expect(page.getByTestId("repo-title")).toHaveText("Loeschrepo");
  const cloneUrl = await page.getByTestId("clone-url").inputValue();
  await page.getByTestId("repo-token-link").click();
  const section = page.getByTestId("repo-tokens");

  async function create(name: string): Promise<string> {
    await section.getByLabel("Name", { exact: true }).fill(name);
    await section.getByRole("button", { name: "Token anlegen" }).click();
    await expect(section.getByTestId(`repo-token-${name}`)).toHaveAttribute("data-state", "active");
    const secretEl = section.getByTestId("new-repo-token");
    await expect(secretEl).toHaveText(/^dbr_[A-Za-z0-9_-]{48}$/);
    return (await secretEl.textContent()) ?? "";
  }

  // Aktives Token: klonen geht, nach dem Löschen nicht mehr, Eintrag weg
  const secret = await create("Aktiv");
  const dir = path.join(work, "loeschen");
  expect((await git(["clone", "-q", withToken(cloneUrl, secret), dir])).code).toBe(0);
  await section.getByTestId("repo-token-Aktiv").getByRole("button", { name: "Löschen" }).click();
  await expect(page.getByTestId("repo-token-Aktiv")).toHaveCount(0);
  expect((await git(["fetch", "-q", "origin"], dir)).code).not.toBe(0);
  expect((await git(["clone", "-q", withToken(cloneUrl, secret), path.join(work, "loeschen-2")])).code).not.toBe(0);

  // Widerrufenes Token: bleibt nach dem Widerrufen sichtbar, Löschen entfernt es
  await create("Alt");
  await page.getByTestId("repo-token-Alt").getByRole("button", { name: "Widerrufen" }).click();
  await expect(page.getByTestId("repo-token-Alt")).toHaveAttribute("data-state", "revoked");
  await expect(page.getByTestId("repo-token-Alt").getByRole("button", { name: "Widerrufen" })).toHaveCount(0);
  await page.getByTestId("repo-token-Alt").getByRole("button", { name: "Löschen" }).click();
  await expect(page.getByTestId("repo-token-Alt")).toHaveCount(0);
  await page.reload();
  await expect(page.getByTestId("repo-tokens")).toContainText("Noch keine Tokens");
  // Ohne beendete Tokens kein Sammel-Knopf
  await expect(page.getByTestId("repo-token-delete-ended")).toHaveCount(0);

  // Alle beendeten löschen: widerrufenes weg, aktives bleibt und klont weiter
  await create("Beendet");
  await page.getByTestId("repo-token-Beendet").getByRole("button", { name: "Widerrufen" }).click();
  await expect(page.getByTestId("repo-token-Beendet")).toHaveAttribute("data-state", "revoked");
  const keep = await create("Bleibt");
  await page.getByTestId("repo-token-delete-ended").getByRole("button", { name: "Alle beendeten löschen" }).click();
  await expect(page.getByTestId("repo-token-Beendet")).toHaveCount(0);
  await expect(page.getByTestId("repo-token-Bleibt")).toHaveAttribute("data-state", "active");
  await expect(page.getByTestId("repo-token-delete-ended")).toHaveCount(0);
  expect((await git(["clone", "-q", withToken(cloneUrl, keep), path.join(work, "bleibt")])).code).toBe(0);
});
