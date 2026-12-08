/**
 * Sicherung nach GitHub (docs/komponenten/github-sicherung.md) — ohne jeden
 * Verkehr zu GitHub: scripts/e2e.mjs startet eine Schein-API
 * (scripts/github-fake.mjs) und lenkt die Git-Ziele auf lokale Bare-Repos
 * unter GITHUB_FAKE_GIT_ROOT (wirkt nur mit der *_e2e-Datenbank).
 *
 * Verwalter richtet ein (falsche Eingabe, öffentliches Repo abgelehnt),
 * sichert, sieht den Commit; zweiter Lauf ohne Änderungen; Bearbeiter sieht
 * „Jetzt sichern“, aber kein Einrichten; Leser nur den Stand; Entfernen.
 */
import { spawnSync } from "node:child_process";
import { mkdirSync } from "node:fs";
import path from "node:path";

import { expect, test } from "@playwright/test";

import { fillNote } from "./support/editor";
import { acceptDialogs, createProject, expand, formAlert, inviteUser, loggedInPage, loginAsAdmin, uid } from "./support/helpers";

const remotes = process.env.GITHUB_FAKE_GIT_ROOT;
// Offensichtlich unechtes Token: Die Schein-API verlangt nur irgendeinen Bearer-Wert.
const TOKEN = "e2e-schein-token-ohne-bedeutung-0000";

function git(args: string[], cwd?: string) {
  const r = spawnSync("git", args, { cwd, encoding: "utf8", env: { ...process.env, GIT_CONFIG_NOSYSTEM: "1", GIT_TERMINAL_PROMPT: "0" } });
  expect(r.status, `git ${args.join(" ")}\n${r.stderr}`).toBe(0);
  return r.stdout;
}

test("Verwalter richtet ein und sichert, Bearbeiter löst aus, Leser sieht nur den Stand", async ({ page, browser }) => {
  test.skip(!remotes, "nur über npm run test:e2e (GITHUB_FAKE_GIT_ROOT)");
  test.setTimeout(180_000);
  const tag = uid();
  const owner = `e2e-${tag}`;
  const editor = `gh-bearbeiter-${tag}@example.test`;
  const viewer = `gh-leser-${tag}@example.test`;
  acceptDialogs(page);
  await loginAsAdmin(page);
  await inviteUser(page, editor);
  await inviteUser(page, viewer);
  await createProject(page, `E2E GitHub ${tag}`);
  const projectUrl = page.url();

  await page.goto(`${projectUrl}/notizen/neu`);
  await page.getByLabel("Titel").fill("Gesicherte Notiz");
  await fillNote(page, `Inhalt ${tag}`);
  await page.getByRole("button", { name: "Anlegen" }).click();
  await expect(page.getByTestId("note-title")).toHaveText("Gesicherte Notiz");

  for (const [email, role] of [
    [editor, "EDITOR"],
    [viewer, "VIEWER"],
  ]) {
    await page.goto(`${projectUrl}/mitglieder`);
    await page.getByLabel("Nutzer").selectOption({ label: email });
    await page.getByLabel("Rolle", { exact: true }).selectOption(role);
    await page.getByRole("button", { name: "Hinzufügen" }).click();
    await expect(page.getByTestId(`member-${email}`)).toBeVisible();
  }

  // Ohne Ziel: Bearbeiter sieht den Abschnitt gar nicht.
  const ed = await loggedInPage(browser, editor);
  await ed.goto(`${projectUrl}/sicherung`);
  await expect(ed.getByTestId("project-title")).toBeVisible();
  await expect(ed.getByTestId("github-backup")).toHaveCount(0);

  // Verwalter: Abschnitt mit Anleitung und Hinweis.
  await page.goto(`${projectUrl}/sicherung`);
  const section = page.getByTestId("github-backup");
  await expect(section.getByTestId("github-backup-summary")).toContainText("nicht eingerichtet");
  await expand(page, "github-backup");
  await expect(section).toContainText("verlassen dabei diese Instanz");
  await expect(section).toContainText("Contents: Read and write");

  // Ungültige Eingabe, dann öffentliches Repo → abgelehnt.
  await page.locator("#gh-project-repo").fill("https://gitlab.com/x/y");
  await page.locator("#gh-project-token").fill(TOKEN);
  await section.getByRole("button", { name: "Ziel einrichten" }).click();
  await expect(formAlert(page)).toContainText("github.com");
  await page.locator("#gh-project-repo").fill(`oeffentlich-${tag}/sicherung`);
  await page.locator("#gh-project-token").fill(TOKEN);
  await section.getByRole("button", { name: "Ziel einrichten" }).click();
  await expect(formAlert(page)).toContainText("öffentlich");
  await expect(section.getByTestId("github-backup-target")).toHaveCount(0);

  // Privates Repo (Schein-API) → gespeichert; das Token kommt nie zurück.
  const bare = path.join(remotes!, owner, "sicherung.git");
  mkdirSync(path.dirname(bare), { recursive: true });
  git(["init", "--bare", "--quiet", bare]);
  await page.locator("#gh-project-repo").fill(`https://github.com/${owner}/sicherung`);
  await page.locator("#gh-project-token").fill(TOKEN);
  await section.getByRole("button", { name: "Ziel einrichten" }).click();
  await expect(section.getByTestId("github-backup-target")).toContainText(`${owner}/sicherung`);
  await expect(section).toContainText("Noch nicht gesichert.");
  expect(await page.content()).not.toContain(TOKEN);

  // Jetzt sichern → Worker schiebt in das Bare-Repo.
  await section.getByRole("button", { name: "Jetzt sichern" }).click();
  await expect(section.getByTestId("github-backup-ok")).toContainText("neuer Commit", { timeout: 60_000 });
  const files = git(["ls-tree", "-r", "--name-only", "main"], bare).split("\n");
  expect(files).toEqual(expect.arrayContaining(["README.md", "notizen/Gesicherte Notiz.md"]));
  expect(git(["show", "main:notizen/Gesicherte Notiz.md"], bare)).toContain(`Inhalt ${tag}`);
  expect(git(["log", "-1", "--format=%an <%ae>", "main"], bare).trim()).toBe("Digital Brain <sicherung@digital-brain.invalid>");
  const first = git(["rev-parse", "main"], bare).trim();

  // Bearbeiter: sieht Ziel und „Jetzt sichern“, aber kein Einrichten. Zweiter Lauf ohne Änderungen.
  await ed.goto(`${projectUrl}/sicherung`);
  const edSection = ed.getByTestId("github-backup");
  await expand(ed, "github-backup");
  await expect(edSection.getByTestId("github-backup-ok")).toBeVisible();
  await expect(edSection.getByText("Ziel ändern")).toHaveCount(0);
  await expect(ed.locator("#gh-project-token")).toHaveCount(0);
  await edSection.getByRole("button", { name: "Jetzt sichern" }).click();
  await expect(edSection.getByTestId("github-backup-ok")).toContainText("keine Änderungen", { timeout: 60_000 });
  expect(git(["rev-parse", "main"], bare).trim()).toBe(first);
  await ed.context().close();

  // Leser: Stand sichtbar, kein Knopf.
  const vi = await loggedInPage(browser, viewer);
  await vi.goto(`${projectUrl}/sicherung`);
  const viSection = vi.getByTestId("github-backup");
  await expand(vi, "github-backup");
  await expect(viSection.getByTestId("github-backup-target")).toContainText(`${owner}/sicherung`);
  await expect(viSection.getByRole("button", { name: "Jetzt sichern" })).toHaveCount(0);
  await expect(viSection.getByText("Ziel ändern")).toHaveCount(0);
  await vi.context().close();

  // Verwalter entfernt das Ziel; das Repo bleibt unverändert.
  await page.reload();
  await expand(page, "github-backup");
  await section.getByText("Ziel ändern").click();
  await section.getByRole("button", { name: "Ziel entfernen" }).click();
  await expect(section.getByTestId("github-backup-target")).toHaveCount(0);
  await expect(section.getByRole("button", { name: "Ziel einrichten" })).toBeVisible();
  expect(git(["rev-parse", "main"], bare).trim()).toBe(first);
});
