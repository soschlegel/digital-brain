/**
 * Notiz als Checkliste (docs/komponenten/aufgaben.md, „Checklisten“) und
 * Zeit-Erkennung ohne Jahr (docs/komponenten/kalender.md): Hinweis auf der
 * Sammelseite, Schalter unter „Mehr“, Etikett, Kästchen bleiben abhakbar,
 * Sammelseite und Reiter blenden sie aus („Einblenden“); kürzlich
 * vergangene Daten ohne Jahr ergeben keinen Termin.
 */
import { devices, expect, test, type Page } from "@playwright/test";

import { withDb } from "./support/db";
import { fillNote } from "./support/editor";
import { createProject, expand, expectMoreMenuDone, loginAsAdmin, uid } from "./support/helpers";

const slugOf = (url: string) => new URL(url).pathname.split("/")[2];

const PACKLISTE = Array.from({ length: 16 }, (_, i) => `- [ ] Teil ${i + 1}`).join("\n") + "\n";

async function newNote(page: Page, slug: string, title: string, content: string) {
  await page.goto(`/projekte/${slug}/notizen/neu`);
  await page.getByLabel("Titel").fill(title);
  await fillNote(page, content);
  await page.getByRole("button", { name: "Anlegen" }).click();
  await expect(page.getByTestId("note-title")).toContainText(title);
}

async function checklistFlag(slug: string, title: string): Promise<boolean | null> {
  return withDb(async (c) => {
    const r = await c.query<{ checklist: boolean }>(`SELECT n.checklist FROM "Note" n JOIN "Project" p ON p.id = n."projectId" WHERE p.slug = $1 AND n.title = $2`, [slug, title]);
    return r.rows[0]?.checklist ?? null;
  });
}

async function noteContent(slug: string, title: string): Promise<string> {
  return withDb(async (c) => {
    const r = await c.query<{ content: string }>(`SELECT n.content FROM "Note" n JOIN "Project" p ON p.id = n."projectId" WHERE p.slug = $1 AND n.title = $2`, [slug, title]);
    return r.rows[0]?.content ?? "";
  });
}

/** „T.M.“ eines Tages relativ zu heute (Berlin genügt hier: mehrere Tage Abstand). */
function dayMonth(offsetDays: number): string {
  const d = new Date(Date.now() + offsetDays * 86_400_000);
  return `${d.getDate()}.${d.getMonth() + 1}.`;
}

test("Desktop: Hinweis, als Checkliste führen, ausgeblendet und einblendbar, weiter abhakbar", async ({ page }) => {
  await loginAsAdmin(page);
  await createProject(page, `E2E Checkliste ${uid()}`);
  const slug = slugOf(page.url());
  await newNote(page, slug, "Haus", "- [ ] Dach prüfen\n");
  await newNote(page, slug, "Packliste", PACKLISTE);

  // Sammelseite: Hinweis „Packliste oder Sammlung?“ mit Link auf die Notiz, nie automatisch umgestellt.
  await page.goto(`/aufgaben?projekt=${slug}`);
  const hint = page.getByTestId("tasks-checklist-hint");
  await expect(hint).toContainText("Packliste");
  await expect(page.getByTestId("task-item")).toHaveCount(17);
  expect(await checklistFlag(slug, "Packliste")).toBe(false);
  await hint.getByTestId("tasks-checklist-hint-note").click();

  // Schalter unter „Mehr“: Etikett erscheint, keine neue Version.
  await page.getByTestId("content-more").locator("summary").click();
  await page.getByTestId("content-more").getByRole("button", { name: "Als Checkliste führen" }).click();
  await expectMoreMenuDone(page, "Als Checkliste geführt.");
  await expect(page.getByTestId("checklist-badge")).toBeVisible();
  await expect.poll(() => checklistFlag(slug, "Packliste")).toBe(true);
  await expect(page.getByTestId("note-meta")).toContainText("Version 1");

  // In der Notiz bleibt alles abhakbar (der Eintrag wandert ins Archiv „Erledigt (1)“).
  await page.getByTestId("task-checkbox").first().click();
  await expect.poll(() => noteContent(slug, "Packliste")).toContain("- [x] Teil 1\n");

  // Sammelseite: nur noch die echte Aufgabe, Zahl der ausgeblendeten, „Einblenden“ zeigt sie mit Kennzeichen.
  await page.goto(`/aufgaben?projekt=${slug}`);
  await expect(page.getByTestId("task-item")).toHaveCount(1);
  await expect(page.getByTestId("tasks-checklist-hint")).toHaveCount(0);
  await expect(page.getByTestId("tasks-checklists")).toContainText("15 Einträge aus Checklisten ausgeblendet");
  await page.getByTestId("tasks-checklists-toggle").click();
  await expect(page).toHaveURL(/checklisten=1/);
  await expect(page.getByTestId("task-item")).toHaveCount(16);
  await expect(page.getByTestId("task-note-link").filter({ hasText: "Packliste (Checkliste)" }).first()).toBeVisible();

  // Reiter „Aufgaben“ des Projekts: ebenso.
  await page.goto(`/projekte/${slug}/aufgaben`);
  await expect(page.getByTestId("task-item")).toHaveCount(1);
  await expect(page.getByTestId("tasks-checklists")).toContainText("ausgeblendet");

  // Schnelleingabe dort: Die Checkliste steht nicht zur Wahl, die neue Aufgabe ist sofort zu sehen.
  await expand(page, "new-task");
  const form = page.getByTestId("task-quick-add");
  await expect(form.getByLabel("In Notiz").locator("option")).toHaveText(["Sammel-Notiz „Aufgaben“", "Haus"]);
  await form.getByLabel("Neue Aufgabe").fill("Rauchmelder testen");
  await form.getByRole("button", { name: "Aufgabe anlegen" }).click();
  await expect(page.getByTestId("task-text").filter({ hasText: "Rauchmelder testen" })).toBeVisible();
});

test("Zeit-Erkennung: kürzlich vergangenes Datum ohne Jahr ergibt keinen Termin, späteres schon", async ({ page }) => {
  await loginAsAdmin(page);
  await createProject(page, `E2E Datum ${uid()}`);
  const slug = slugOf(page.url());
  const past = dayMonth(-3);
  await newNote(page, slug, "Projekt-Übersicht", `- Lieferant geklärt (${past})\n\nStand vom ${dayMonth(-10)}\n`);
  await expect(page.getByTestId("date-suggestions")).toHaveCount(0);

  await newNote(page, slug, "Termine", `- [ ] Steuer abgeben am @${dayMonth(120)}\n`);
  await expect(page.getByTestId("date-suggestions")).toBeVisible();
  await page.goto(`/projekte/${slug}/aufgaben`);
  await expect(page.getByTestId("task-due")).toHaveCount(1);
});

test.describe("Handy", () => {
  const pixel = devices["Pixel 7"];
  test.use({ viewport: { width: 390, height: 844 }, userAgent: pixel.userAgent, deviceScaleFactor: pixel.deviceScaleFactor, isMobile: true, hasTouch: true });

  test("Schalter unter „Mehr“ antippen; Etikett und Zeile „ausgeblendet“ ohne Filter aufzuklappen", async ({ page }) => {
    await loginAsAdmin(page);
    await createProject(page, `E2E Checkliste mobil ${uid()}`);
    const slug = slugOf(page.url());
    await newNote(page, slug, "Packliste", PACKLISTE);
    await page.getByTestId("content-more").locator("summary").tap();
    await page.getByTestId("content-more").getByRole("button", { name: "Als Checkliste führen" }).tap();
    await expectMoreMenuDone(page, "Als Checkliste geführt.");
    await expect(page.getByTestId("checklist-badge")).toBeVisible();
    await page.goto(`/aufgaben?projekt=${slug}`);
    // Die Zeile steht außerhalb der eingeklappten Filter.
    await expect(page.getByTestId("tasks-checklists")).toBeVisible();
    const toggle = page.getByTestId("tasks-checklists-toggle");
    expect((await toggle.boundingBox())!.height).toBeGreaterThanOrEqual(44);
    await toggle.tap();
    await expect(page.getByTestId("task-item")).toHaveCount(16);
  });
});
