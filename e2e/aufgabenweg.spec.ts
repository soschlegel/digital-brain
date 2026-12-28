/**
 * Alltagsweg „Aufgabe anlegen und abhaken“ (docs/komponenten/aufgaben.md):
 * Schnelleingabe mit Umschalter „Notiz | Aufgabe“ (Art wird gemerkt), „+
 * Aufgabe“ mit Ortswahl auf /aufgaben, Anzeige ohne erkannte Zeitangabe,
 * Abhaken mit „Erledigt · Rückgängig“; am Handy über „Neu“ in der unteren
 * Leiste und Tipp auf den Zeilentext.
 */
import { devices, expect, test, type Page } from "@playwright/test";

import { withDb } from "./support/db";
import { createProject, createTopic, expand, loginAsAdmin, pickPlace, uid } from "./support/helpers";

function task(page: Page, text: string) {
  return page.getByTestId("task-item").filter({ has: page.getByTestId("task-text").getByText(text, { exact: true }) });
}

const slugOf = (url: string) => new URL(url).pathname.split("/")[2];

async function noteContent(projectSlug: string, title: string): Promise<string> {
  return withDb(async (c) => {
    const r = await c.query<{ content: string }>(`SELECT n.content FROM "Note" n JOIN "Project" p ON p.id = n."projectId" WHERE p.slug = $1 AND n.title = $2`, [projectSlug, title]);
    // Je Ort eine eigene Sammel-Notiz „Aufgaben“ (Projekt und Topic): alle zusammen prüfen.
    return r.rows.map((x) => x.content).join("\n");
  });
}

test("Desktop: Schnelleingabe als Aufgabe, „+ Aufgabe“ mit Ort, Rückgängig", async ({ page }) => {
  await loginAsAdmin(page);
  const id = uid();
  const name = `E2E Aufgabenweg ${id}`;
  await createProject(page, name);
  const slug = slugOf(page.url());
  await createTopic(page, "Haus");

  // Übersicht: Umschalter auf „Aufgabe“, Ort wählen, anlegen.
  await page.goto("/");
  await page.getByTestId("quick-kind").getByText("Aufgabe", { exact: true }).click();
  await expect(page.locator("#quick-note-title")).toBeHidden();
  await page.locator("#quick-note-content").fill(`Schornsteinfeger anrufen morgen ${id}`);
  // Datum ohne @: Vorschlag unter dem Feld, ein Klick setzt das @ in den Text.
  await expect(page.getByTestId("due-hint")).toContainText("Fällig morgen");
  await page.getByTestId("due-hint-accept").click();
  await expect(page.locator("#quick-note-content")).toHaveValue(`Schornsteinfeger anrufen @morgen ${id}`);
  await expect(page.getByTestId("due-hint")).toHaveCount(0);
  await pickPlace(page, "Ablegen in", name, "Haus");
  await page.getByRole("button", { name: "Aufgabe anlegen" }).click();
  await expect(page.getByTestId("quick-note-done")).toContainText("Aufgabe angelegt");
  expect(await noteContent(slug, "Aufgaben")).toContain(`- [ ] Schornsteinfeger anrufen @morgen ${id}`);
  // Die Art bleibt gemerkt.
  await page.reload();
  await expect(page.getByTestId("quick-kind-aufgabe")).toBeChecked();

  // Liste: Text ohne „morgen“, Datum daneben; der Notiztext bleibt unverändert.
  await page.goto(`/aufgaben?projekt=${slug}`);
  const row = task(page, `Schornsteinfeger anrufen ${id}`);
  await expect(row).toHaveCount(1);
  await expect(row.getByTestId("task-due")).not.toBeEmpty();

  // „+ Aufgabe“ auf der Sammelseite: Ort vorbelegt mit dem gefilterten Projekt.
  await expand(page, "new-task");
  await page.getByLabel("Neue Aufgabe").fill(`Fahrrad aufpumpen ${id}`);
  await page.getByRole("button", { name: "Aufgabe anlegen" }).click();
  await expect(page.getByTestId("task-saved")).toContainText("Aufgabe angelegt");
  await expect(task(page, `Fahrrad aufpumpen ${id}`)).toHaveCount(1);
  expect(await noteContent(slug, "Aufgaben")).toContain(`- [ ] Fahrrad aufpumpen ${id}`);

  // Abhaken → Meldung → Rückgängig.
  await task(page, `Fahrrad aufpumpen ${id}`).getByTestId("task-checkbox").check();
  await expect(task(page, `Fahrrad aufpumpen ${id}`)).toHaveCount(0);
  await expect(page.getByTestId("toast")).toContainText(`Erledigt · Fahrrad aufpumpen ${id}`);
  // Eine Meldungsstelle für die ganze App (allgemeiner Baustein, eine Live-Region).
  await expect(page.getByTestId("toast-region")).toHaveCount(1);
  await page.getByTestId("toast").getByTestId("toast-action").click();
  await expect(task(page, `Fahrrad aufpumpen ${id}`)).toHaveCount(1);
  expect(await noteContent(slug, "Aufgaben")).toContain(`- [ ] Fahrrad aufpumpen ${id}`);

  // Breit hakt ein Klick auf den Text nicht ab, er öffnet die Detailansicht der Aufgabe.
  await task(page, `Fahrrad aufpumpen ${id}`).getByTestId("task-text").click();
  await expect(page.getByTestId("task-detail-text")).toHaveText(`Fahrrad aufpumpen ${id}`);
  await expect(page.getByTestId("task-detail").getByTestId("task-checkbox")).not.toBeChecked();
  expect(await noteContent(slug, "Aufgaben")).toContain(`- [ ] Fahrrad aufpumpen ${id}`);
});

test.describe("Handy", () => {
  const pixel = devices["Pixel 7"];
  test.use({ viewport: { width: 390, height: 844 }, userAgent: pixel.userAgent, deviceScaleFactor: pixel.deviceScaleFactor, isMobile: true, hasTouch: true });

  test("„Neu“ → Aufgabe, in der Leiste „Aufgaben“, Tipp auf den Text hakt ab, Rückgängig", async ({ page }) => {
    await loginAsAdmin(page);
    const id = uid();
    const name = `E2E Aufgabenweg mobil ${id}`;
    await createProject(page, name);
    const slug = slugOf(page.url());

    const bar = page.getByTestId("bottom-nav");
    await bar.getByTestId("bottom-nav-new").tap();
    await page.getByTestId("quick-kind").getByText("Aufgabe", { exact: true }).tap();
    await page.locator("#quick-note-content").fill(`Müll rausstellen ${id}`);
    await pickPlace(page, "Ablegen in", name);
    await page.getByRole("button", { name: "Aufgabe anlegen" }).tap();
    await expect(page.getByTestId("quick-note-done")).toContainText("Aufgabe angelegt");

    await bar.getByRole("link", { name: "Aufgaben", exact: true }).tap();
    await expect(page).toHaveURL(/\/aufgaben$/);
    await page.goto(`/aufgaben?projekt=${slug}`);
    const row = task(page, `Müll rausstellen ${id}`);
    await row.getByTestId("task-text").tap();
    await expect(row).toHaveCount(0);
    await expect(page.getByTestId("toast")).toBeVisible();
    await page.getByTestId("toast").getByTestId("toast-action").tap();
    await expect(row).toHaveCount(1);
    expect(await noteContent(slug, "Aufgaben")).toContain(`- [ ] Müll rausstellen ${id}`);
  });
});
