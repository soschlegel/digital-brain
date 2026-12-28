/**
 * Anmerkungen zu Aufgaben (docs/komponenten/aufgaben.md#anmerkungen): aus
 * der Liste in die Detailansicht, Anmerkung anlegen und ändern (mit Verweis
 * und Projekt-Link), Zeichen in der Liste, Konflikt ohne Textverlust,
 * verwaiste Anmerkung in der Notiz zuordnen; zurückgekehrte Zeile bekommt
 * ihre Anmerkung wieder, „Verwendet in“ nennt die Aufgabe, Leser sehen nur;
 * am Handy eigener Link statt Tipp auf den Text.
 */
import { devices, expect, test, type Page } from "@playwright/test";

import { withDb } from "./support/db";
import { fillNote } from "./support/editor";
import { createProject, inviteUser, loggedInPage, loginAsAdmin, uid } from "./support/helpers";

const slugOf = (url: string) => new URL(url).pathname.split("/")[2];

function task(page: Page, text: string) {
  return page.getByTestId("task-item").filter({ has: page.getByTestId("task-text").getByText(text, { exact: true }) });
}

async function newNote(page: Page, slug: string, title: string, content: string) {
  await page.goto(`/projekte/${slug}/notizen/neu`);
  await page.getByLabel("Titel").fill(title);
  await fillNote(page, content);
  await page.getByRole("button", { name: "Anlegen" }).click();
  await expect(page.getByTestId("note-title")).toContainText(title);
}

async function remark(taskText: string): Promise<{ content: string; version: number; taskId: string | null } | undefined> {
  return withDb(async (c) => (await c.query(`SELECT content, version, "taskId" FROM "TaskRemark" WHERE "taskText" = $1`, [taskText])).rows[0]);
}

test("Desktop: Detailansicht, Anmerkung, Konflikt, verwaist und wieder zugeordnet", async ({ page }) => {
  await loginAsAdmin(page);
  const id = uid();
  const name = `E2E Anmerkung ${id}`;
  await createProject(page, name);
  const slug = slugOf(page.url());
  await newNote(page, slug, "Haus", `- [ ] Zaun streichen ${id}\n- [ ] Heizung entlüften ${id}\n`);
  const noteUrl = page.url();

  // Klick auf den Text führt in die Aufgabe, nicht in die Notiz.
  await page.goto(`/projekte/${slug}/aufgaben`);
  await task(page, `Zaun streichen ${id}`).getByTestId("task-text").click();
  await expect(page).toHaveURL(/\/aufgaben\/[^/]+$/);
  await expect(page.getByTestId("task-detail-text")).toHaveText(`Zaun streichen ${id}`);
  await expect(page.getByTestId("remark-empty")).toBeVisible();

  await page.getByTestId("remark-edit").click();
  await fillNote(page, "Erst **schleifen**. ");
  await page.getByTestId("remark-place-link").selectOption({ label: name });
  await page.getByTestId("remark-save").click();
  await expect(page.getByTestId("remark-editor")).toHaveCount(0);
  const section = page.getByTestId("task-remark");
  await expect(section.locator("strong")).toHaveText("schleifen");
  await expect(section.getByRole("link", { name })).toHaveAttribute("href", `/projekte/${slug}`);

  // Konflikt: Inzwischen hat jemand anders gespeichert — der eigene Text bleibt stehen.
  await page.getByTestId("remark-edit").click();
  await fillNote(page, "Mein Stand");
  await withDb((c) => c.query(`UPDATE "TaskRemark" SET content = 'Anderer Stand', version = version + 1 WHERE "taskText" = $1`, [`Zaun streichen ${id}`]));
  await page.getByTestId("remark-save").click();
  await expect(page.getByTestId("remark-error")).toContainText("inzwischen geändert");
  await expect(page.getByTestId("remark-editor").locator(".cm-content")).toContainText("Mein Stand");
  await page.getByRole("button", { name: "Neu laden (verwirft deinen Text)" }).click();
  await expect(section).toContainText("Anderer Stand");

  // Zeichen in der Liste nur bei der Aufgabe mit Anmerkung.
  await page.goto(`/projekte/${slug}/aufgaben`);
  await expect(task(page, `Zaun streichen ${id}`).getByTestId("task-detail-link")).toHaveText("Anmerkung");
  await expect(task(page, `Heizung entlüften ${id}`).getByTestId("task-detail-link")).toHaveText("Details");

  // Zeile ganz neu geschrieben (ohne die gemeinsame Kennung, sonst gälte sie dem Abgleich als umbenannt): verwaist in der Notiz, dort neu zuordnen.
  await page.goto(`${noteUrl}/bearbeiten`);
  await fillNote(page, `- [ ] Protokoll der Sitzung abtippen\n- [ ] Heizung entlüften ${id}\n`);
  await page.getByRole("button", { name: "Speichern", exact: true }).click();
  await expect.poll(async () => (await remark(`Zaun streichen ${id}`))?.taskId).toBeNull();
  await page.goto(noteUrl);
  const orphan = page.getByTestId("orphan-remark");
  await expect(orphan).toContainText(`Zaun streichen ${id}`);
  await orphan.getByLabel("Aufgabe in dieser Notiz").selectOption({ label: `Protokoll der Sitzung abtippen` });
  await orphan.getByRole("button", { name: "Zuordnen" }).click();
  await expect(page.getByTestId("orphan-remarks")).toHaveCount(0);
  await page.locator('[data-testid="note-task-detail-link"][data-remark="1"]').click();
  await expect(page.getByTestId("task-detail-text")).toHaveText(`Protokoll der Sitzung abtippen`);
  await expect(page.getByTestId("task-remark")).toContainText("Anderer Stand");

  // Unbekannte Aufgabe: 404.
  expect((await page.goto("/aufgaben/gibt-es-nicht"))!.status()).toBe(404);
});

test("Zeile kommt zurück: Anmerkung hängt wieder daran; „Verwendet in“ am Ziel; Leser sehen nur", async ({ page, browser }) => {
  await loginAsAdmin(page);
  const id = uid();
  await createProject(page, `E2E Anmerkung Rückkehr ${id}`);
  const projectUrl = page.url();
  const slug = slugOf(projectUrl);
  await newNote(page, slug, `Farben ${id}`, "Schwedenrot");
  const farbenUrl = page.url();
  // Mit Datum: Leser bekommen auch den Kalender-Knopf.
  const line = `- [ ] Zaun streichen ${id} am @3.1.2099`;
  await newNote(page, slug, "Haus", `${line}\n- [ ] Heizung entlüften ${id}\n`);
  const noteUrl = page.url();
  await page.goto(`${projectUrl}/aufgaben`);
  await task(page, `Zaun streichen ${id}`).getByTestId("task-detail-link").click();
  await page.getByTestId("remark-edit").click();
  await fillNote(page, `Siehe [Farben](/verweis/notiz/${farbenUrl.split("/").pop()})`);
  await page.getByTestId("remark-save").click();
  await expect(page.getByTestId("remark-editor")).toHaveCount(0);

  const save = async (content: string) => {
    await page.goto(`${noteUrl}/bearbeiten`);
    await fillNote(page, content);
    await page.getByRole("button", { name: "Speichern", exact: true }).click();
  };
  const text = line.slice("- [ ] ".length);
  await save(`- [ ] Heizung entlüften ${id}\n`);
  await expect.poll(async () => (await remark(text))?.taskId).toBeNull();
  await save(`- [ ] Heizung entlüften ${id}\n\nDanach:\n\n${line}\n`);
  await expect.poll(async () => (await remark(text))?.taskId).toBeTruthy();
  await page.goto(noteUrl);
  await expect(page.getByTestId("orphan-remarks")).toHaveCount(0);

  await page.goto(farbenUrl);
  await page.getByTestId("used-in-task").click();
  await expect(page.getByTestId("task-detail-text")).toHaveText(text);
  const taskUrl = page.url();

  const email = `leser-${id}@example.test`;
  await inviteUser(page, email);
  await page.goto(`${projectUrl}/mitglieder`);
  await page.locator("#add-member-user").selectOption({ label: email });
  await page.locator("#add-member-role").selectOption("VIEWER");
  await page.getByRole("button", { name: "Hinzufügen" }).click();
  await expect(page.getByTestId(`member-${email}`)).toBeVisible();
  const reader = await loggedInPage(browser, email);
  await reader.goto(taskUrl);
  await expect(reader.getByTestId("task-lock")).toHaveText("Nur Leserecht");
  await expect(reader.getByTestId("task-remark")).toContainText("Siehe");
  await expect(reader.getByTestId("remark-edit")).toHaveCount(0);
  await reader.context().close();
});

test.describe("Handy", () => {
  const pixel = devices["Pixel 7"];
  test.use({ viewport: { width: 390, height: 844 }, userAgent: pixel.userAgent, deviceScaleFactor: pixel.deviceScaleFactor, isMobile: true, hasTouch: true });

  test("eigener Link in die Aufgabe (44 px), Anmerkung anlegen, kein Überlauf", async ({ page }) => {
    await loginAsAdmin(page);
    const id = uid();
    await createProject(page, `E2E Anmerkung mobil ${id}`);
    const slug = slugOf(page.url());
    await newNote(page, slug, "Haus", `- [ ] Zaun streichen ${id}\n`);
    await page.goto(`/aufgaben?projekt=${slug}`);
    const link = task(page, `Zaun streichen ${id}`).getByTestId("task-detail-link");
    const box = (await link.boundingBox())!;
    expect(box.height).toBeGreaterThanOrEqual(44);
    expect(box.width).toBeGreaterThanOrEqual(44);
    await link.tap();
    await expect(page.getByTestId("task-detail-text")).toBeVisible();
    await page.getByTestId("remark-edit").tap();
    await fillNote(page, "Unterwegs notiert");
    expect(await page.locator(".cm-content").evaluate((el) => parseFloat(getComputedStyle(el).fontSize))).toBeGreaterThanOrEqual(16);
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
    await page.getByTestId("remark-save").tap();
    await expect(page.getByTestId("task-remark")).toContainText("Unterwegs notiert");
    // Der Text steht schon im Editor auf der Seite, bevor gespeichert ist: auf die Datenbank warten.
    await expect.poll(() => remark(`Zaun streichen ${id}`)).toMatchObject({ content: "Unterwegs notiert", version: 1 });
  });
});
