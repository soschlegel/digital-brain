/**
 * Fälligkeit nur aus `@Datum` (docs/komponenten/aufgaben.md#fälligkeit):
 * unmarkiertes Datum bleibt Text und wird vorgeschlagen — an der Zeile, in der
 * gelesenen Notiz, auf der Detailseite und gesammelt unter „Vorschläge“;
 * übernehmen setzt das @ in die Notiz, ablehnen gilt je Aufgabe; Leser sehen
 * den Vorschlag ohne Knöpfe.
 */
import { devices, expect, test, type Page } from "@playwright/test";

import { berlinDay, shortDay, withDb } from "./support/db";
import { fillNote } from "./support/editor";
import { createProject, freshUser, loginAsAdmin, uid } from "./support/helpers";

function task(page: Page, text: string) {
  return page.getByTestId("task-item").filter({ has: page.getByTestId("task-text").getByText(text, { exact: true }) });
}

const slugOf = (url: string) => new URL(url).pathname.split("/")[2];

async function newNote(page: Page, slug: string, title: string, content: string): Promise<string> {
  await page.goto(`/projekte/${slug}/notizen/neu`);
  await page.getByLabel("Titel").fill(title);
  await fillNote(page, content);
  await page.getByRole("button", { name: "Anlegen" }).click();
  await expect(page.getByTestId("note-title")).toContainText(title);
  return page.url();
}

async function contentOf(noteUrl: string): Promise<string> {
  const id = noteUrl.split("/").pop();
  return withDb(async (c) => (await c.query<{ content: string }>(`SELECT content FROM "Note" WHERE id = $1`, [id])).rows[0].content.trimEnd());
}

test("Desktop: Vorschlag in Liste, Notiz und Detailseite; übernehmen, ablehnen, alle übernehmen", async ({ page, browser }) => {
  test.setTimeout(120_000);
  const { email, user } = await freshUser(page, browser, "leser");
  await createProject(page, `E2E Fälligkeit ${uid()}`);
  const slug = slugOf(page.url());
  const noteUrl = await newNote(page, slug, "Haus", "- [ ] Milch @morgen\n- [ ] Dach prüfen bis morgen\n- [ ] Version 3.1.2099 einspielen\n- [ ] Heizung übermorgen\n- [ ] Garten 4.1.2099\n");

  // Gelesene Notiz: Vorschlag direkt unter der Aufgabe, keiner an der markierten.
  await expect(page.getByTestId("markdown").getByTestId("due-suggestion")).toHaveCount(4);
  await expect(page.locator("#aufgabe-z1").getByTestId("due-suggestion")).toHaveCount(0);

  // Liste: nur die markierte ist fällig, die übrigen stehen unter „Ohne Datum“ mit ganzem Text.
  await page.goto(`/aufgaben?projekt=${slug}`);
  await expect(page.getByTestId("task-due")).toHaveCount(1);
  await expect(task(page, "Milch").getByTestId("task-due")).toHaveText(shortDay(berlinDay(1)));
  await expect(task(page, "Dach prüfen bis morgen").getByTestId("due-suggestion")).toContainText(shortDay(berlinDay(1)));
  await expect(page.getByTestId("tasks-suggestions-toggle")).toHaveText("Vorschläge (4)");

  // Übernehmen: @ steht in der Notiz, die Aufgabe ist fällig.
  await task(page, "Dach prüfen bis morgen").getByTestId("due-suggestion-accept").click();
  await expect(task(page, "Dach prüfen").getByTestId("task-due")).toHaveText(shortDay(berlinDay(1)));
  expect(await contentOf(noteUrl)).toContain("- [ ] Dach prüfen bis @morgen\n");

  // Ablehnen auf der Detailseite: Vorschlag weg, Notiz unverändert.
  await task(page, "Version 3.1.2099 einspielen").getByTestId("task-detail-link").click();
  await page.getByTestId("task-detail").getByTestId("due-suggestion-dismiss").click();
  await expect(page.getByTestId("due-suggestion")).toHaveCount(0);
  await expect(page.getByTestId("task-due")).toHaveCount(0);
  expect(await contentOf(noteUrl)).toContain("- [ ] Version 3.1.2099 einspielen\n");

  // Leser: sieht den Vorschlag, ohne Knöpfe.
  await withDb((c) =>
    c.query(`INSERT INTO "ProjectMember" ("projectId", "userId", "role", "updatedAt") SELECT p.id, u.id, 'VIEWER', now() FROM "Project" p, "User" u WHERE p.slug = $1 AND u.email = $2`, [slug, email]),
  );
  await user.goto(`/aufgaben?projekt=${slug}&vorschlaege=1`);
  await expect(user.getByTestId("due-suggestion")).toHaveCount(2);
  await expect(user.getByTestId("due-suggestion-accept")).toHaveCount(0);
  await expect(user.getByTestId("due-suggestion-accept-all")).toHaveCount(0);

  // Sammelansicht: die übrigen auf einmal, nach dem erkannten Tag sortiert.
  await page.goto(`/aufgaben?projekt=${slug}`);
  await page.getByTestId("tasks-suggestions-toggle").click();
  await expect(page).toHaveURL(new RegExp(`projekt=${slug}&vorschlaege=1$`));
  await expect(page.getByTestId("task-text")).toHaveText(["Heizung übermorgen", "Garten 4.1.2099"]);
  page.once("dialog", (d) => void d.accept());
  await page.getByTestId("due-suggestion-accept-all").click();
  await expect(page.getByTestId("due-suggestion-bulk")).toContainText("2 übernommen.");
  await expect(page.getByTestId("tasks-empty")).toContainText("Keine Vorschläge offen.");
  expect(await contentOf(noteUrl)).toBe("- [ ] Milch @morgen\n- [ ] Dach prüfen bis @morgen\n- [ ] Version 3.1.2099 einspielen\n- [ ] Heizung @übermorgen\n- [ ] Garten @4.1.2099");
  await page.goto(`/aufgaben?projekt=${slug}`);
  await expect(page.getByTestId("tasks-suggestions")).toHaveCount(0);
  await expect(page.getByTestId("task-due")).toHaveCount(4);
});

test.describe("Handy", () => {
  const pixel = devices["Pixel 7"];
  test.use({ viewport: { width: 390, height: 844 }, userAgent: pixel.userAgent, deviceScaleFactor: pixel.deviceScaleFactor, isMobile: true, hasTouch: true });

  test("Vorschlag am Feld „+ Eintrag“; Knöpfe groß genug, nichts läuft seitlich hinaus", async ({ page }) => {
    await loginAsAdmin(page);
    await createProject(page, `E2E Fälligkeit mobil ${uid()}`);
    const slug = slugOf(page.url());
    const noteUrl = await newNote(page, slug, "Einkauf", "- [ ] Milch bis morgen\n");
    const field = page.getByTestId("task-list-add-input");
    await field.fill("Brot übermorgen");
    await page.getByTestId("due-hint-accept").tap();
    await expect(field).toHaveValue("Brot @übermorgen");
    await field.press("Enter");
    await expect.poll(() => contentOf(noteUrl)).toBe("- [ ] Milch bis morgen\n- [ ] Brot @übermorgen");
    const accept = page.getByTestId("due-suggestion-accept");
    expect((await accept.boundingBox())!.height).toBeGreaterThanOrEqual(44);
    const m = await page.evaluate(() => ({ sw: document.documentElement.scrollWidth, cw: document.documentElement.clientWidth }));
    expect(m.sw).toBeLessThanOrEqual(m.cw);
    await accept.tap();
    await expect.poll(() => contentOf(noteUrl)).toBe("- [ ] Milch bis @morgen\n- [ ] Brot @übermorgen");
  });
});
