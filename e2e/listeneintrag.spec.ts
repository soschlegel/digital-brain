/**
 * „+ Eintrag“ unter Aufgabenlisten der gelesenen Notiz und der haftende
 * Editor-Kopf am Handy (docs/komponenten/aufgaben.md, notizen.md): mehrere
 * Einträge hintereinander, genau die gemeinte Liste, Feld bleibt
 * fokussiert, kein Feld ohne Schreibrecht und unter Listen ohne Kästchen;
 * am Handy „Fertig“ und Speicherstatus oben, auch nach dem Scrollen.
 */
import { devices, expect, test, type Page } from "@playwright/test";

import { withDb } from "./support/db";
import { fillNote } from "./support/editor";
import { createProject, loginAsAdmin, uid } from "./support/helpers";

const slugOf = (url: string) => new URL(url).pathname.split("/")[2];

async function noteContent(projectSlug: string, title: string): Promise<string> {
  return withDb(async (c) => {
    const r = await c.query<{ content: string }>(`SELECT n.content FROM "Note" n JOIN "Project" p ON p.id = n."projectId" WHERE p.slug = $1 AND n.title = $2`, [projectSlug, title]);
    return r.rows[0]?.content ?? "";
  });
}

const CONTENT = "## Markt\n\n- [ ] Milch\n- [x] Brot\n\n## Drogerie\n\n- [ ] Seife\n\nOhne Kästchen:\n\n- eins\n- zwei\n";

async function newNote(page: Page, slug: string, title: string, content: string) {
  await page.goto(`/projekte/${slug}/notizen/neu`);
  await page.getByLabel("Titel").fill(title);
  await fillNote(page, content);
  await page.getByRole("button", { name: "Anlegen" }).click();
  await expect(page.getByTestId("note-title")).toHaveText(title);
}

test("Desktop: mehrere Einträge in genau diese Liste, Feld bleibt fokussiert", async ({ page }) => {
  await loginAsAdmin(page);
  const id = uid();
  await createProject(page, `E2E Listeneintrag ${id}`);
  const slug = slugOf(page.url());
  await newNote(page, slug, "Einkaufsliste", CONTENT);

  // Zwei Aufgabenlisten → zwei Felder; die Liste ohne Kästchen bekommt keins.
  const adds = page.getByTestId("task-list-add");
  await expect(adds).toHaveCount(2);
  // Das Feld steht unter den offenen Einträgen, vor „Erledigt (1)“.
  const markt = adds.first();
  const field = markt.getByTestId("task-list-add-input");
  await field.click();
  for (const t of ["Eier", "Butter"]) {
    await field.fill(t);
    await field.press("Enter");
    await expect(field).toHaveValue("");
    await expect(field).toBeFocused();
  }
  await expect(page.getByTestId("task-checkbox")).toHaveCount(5);
  await expect.poll(() => noteContent(slug, "Einkaufsliste")).toBe(
    "## Markt\n\n- [ ] Milch\n- [x] Brot\n- [ ] Eier\n- [ ] Butter\n\n## Drogerie\n\n- [ ] Seife\n\nOhne Kästchen:\n\n- eins\n- zwei\n",
  );
  await expect(field).toBeFocused();

  // Knopf statt Enter, zweite Liste.
  await adds.nth(1).getByTestId("task-list-add-input").fill("Zahnpasta");
  await adds.nth(1).getByTestId("task-list-add-submit").click();
  await expect.poll(() => noteContent(slug, "Einkaufsliste")).toContain("- [ ] Seife\n- [ ] Zahnpasta\n");
});

test.describe("Handy", () => {
  const pixel = devices["Pixel 7"];
  test.use({ viewport: { width: 390, height: 844 }, userAgent: pixel.userAgent, deviceScaleFactor: pixel.deviceScaleFactor, isMobile: true, hasTouch: true });

  test("„+ Eintrag“ antippen und eintragen; Editor: Kopf mit Status und „Fertig“ haftet oben", async ({ page }) => {
    await loginAsAdmin(page);
    const id = uid();
    await createProject(page, `E2E Listeneintrag mobil ${id}`);
    const slug = slugOf(page.url());
    await newNote(page, slug, "Einkaufsliste", CONTENT + "\n" + Array.from({ length: 40 }, (_, i) => `Absatz ${i}`).join("\n\n"));
    const field = page.getByTestId("task-list-add").first().getByTestId("task-list-add-input");
    expect((await field.boundingBox())!.height).toBeGreaterThanOrEqual(44);
    await field.tap();
    await field.fill("Äpfel");
    await field.press("Enter");
    await expect(field).toBeFocused();
    await expect.poll(() => noteContent(slug, "Einkaufsliste")).toContain("- [x] Brot\n- [ ] Äpfel\n");

    await page.getByRole("link", { name: "Bearbeiten" }).tap();
    const head = page.getByTestId("editor-head");
    // Kompakter Kopf: keine Reiter, der Text beginnt in der oberen Hälfte.
    await expect(page.getByTestId("place-sections-row")).toBeHidden();
    await expect(page.locator(".cm-editor")).toBeVisible();
    expect((await page.locator(".cm-editor").boundingBox())!.y).toBeLessThan(844 / 2);
    await expect(head.getByTestId("note-save-status")).toBeVisible();
    await expect(head.getByRole("button", { name: "Fertig" })).toBeVisible();
    // „Schließen“ unten gibt es schmal nicht mehr (Fertig ersetzt es).
    await expect(page.getByRole("button", { name: "Schließen", exact: true })).toHaveCount(0);
    // Kopf über der Werkzeugleiste; nach dem Scrollen bleibt er oben sichtbar.
    const toolbar = page.getByTestId("editor-toolbar");
    expect((await head.boundingBox())!.y).toBeLessThan((await toolbar.boundingBox())!.y);
    await page.evaluate(() => window.scrollBy(0, 700));
    const box = (await head.boundingBox())!;
    expect(box.y).toBeGreaterThanOrEqual(0);
    expect(box.y).toBeLessThan(120);
    await head.getByRole("button", { name: "Fertig" }).tap();
    await expect(page.getByTestId("note-title")).toHaveText("Einkaufsliste");
  });
});
