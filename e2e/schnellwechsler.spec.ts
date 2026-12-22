/**
 * Schnellwechsler (docs/komponenten/rag-suche.md#schnellwechsler): Strg+K,
 * Knopf und Lupe öffnen ihn; Projekte, Topics, Seiten und Titel von Inhalten
 * per Tastatur anspringen; nur Lesbares; Escape; im Notiz-Editor hat Strg+K
 * („Link einfügen“) Vorrang.
 */
import { devices, expect, test, type Page } from "@playwright/test";

import { fillNote, noteSource, noteText } from "./support/editor";
import { createProject, createTopic, freshUser, loginAsAdmin, uid } from "./support/helpers";

const switcher = (page: Page) => page.getByTestId("quick-switcher");
const box = (page: Page) => page.getByRole("combobox", { name: "Suchen oder springen" });

async function openWithKeys(page: Page) {
  await page.locator("main h1").first().click();
  await page.keyboard.press("Control+k");
  await expect(switcher(page)).toBeVisible();
  await expect(box(page)).toBeFocused();
}

test("Strg+K: Projekt, Topic, Seite und Notiz per Tastatur; zweite Person findet Fremdes nicht; Escape", async ({ page, browser }) => {
  const { user: other } = await freshUser(page, browser, "wechsler");
  const tag = uid();
  const project = `Wechsel ${tag}`;
  await createProject(page, project);
  const projectUrl = page.url();
  await createTopic(page, `Kapitel ${tag}`);
  const title = `Notiz ${tag} Fundstück`;
  await page.goto(`${projectUrl}/notizen/neu`);
  await page.getByLabel("Titel").fill(title);
  await fillNote(page, "Inhalt.");
  await page.getByRole("button", { name: "Anlegen" }).click();
  await expect(page.getByTestId("note-title")).toHaveText(title);
  const noteUrl = new URL(page.url()).pathname;

  // Leeres Feld: zuletzt besuchte Orte als Vorschlag.
  await page.goto("/");
  await openWithKeys(page);
  const list = page.getByRole("listbox", { name: "Treffer" });
  await expect(list.getByRole("group", { name: "Zuletzt besucht" })).toContainText(project);
  await expect(box(page)).toHaveAttribute("aria-expanded", "true");

  // Projekt: Name tippen, Enter.
  await box(page).fill(project);
  const first = list.getByRole("option").first();
  await expect(first).toContainText(project);
  await expect(first).toHaveAttribute("aria-selected", "true");
  await expect(box(page)).toHaveAttribute("aria-activedescendant", (await first.getAttribute("id"))!);
  await box(page).press("Enter");
  await expect(page).toHaveURL(projectUrl);
  await expect(switcher(page)).toBeHidden();

  // Topic: Pfeiltasten bis zur Zeile, Enter.
  await openWithKeys(page);
  await box(page).fill(`kapitel ${tag}`);
  await expect(list.getByRole("group", { name: "Topics" }).getByRole("option")).toHaveCount(1);
  while ((await list.locator("[aria-selected=true]").getAttribute("data-kind")) !== "topic") await box(page).press("ArrowDown");
  await box(page).press("Enter");
  await expect(page).toHaveURL(new RegExp(`/topics/kapitel-${tag}$`));

  // Seite der App (auch Einstellungen) über Stichwort.
  await openWithKeys(page);
  await box(page).fill("Zwei-Faktor");
  await expect(list.getByRole("option").first()).toContainText("Sicherheit (Zwei-Faktor)");
  await box(page).press("Enter");
  await expect(page).toHaveURL(/\/einstellungen\/sicherheit$/);

  // Notiz nach Titel (vom Server, nur Lesbares); letzte Zeile ist die Volltextsuche.
  await openWithKeys(page);
  await box(page).fill(`${tag} fundst`);
  const content = list.getByRole("group", { name: "Inhalte" }).getByRole("option");
  await expect(content).toHaveCount(1);
  await expect(content).toContainText(title);
  await expect(content).toContainText(project);
  await expect(list.getByRole("option").last()).toHaveText(`In allen Inhalten suchen: „${tag} fundst“`);
  await box(page).press("ArrowDown");
  await expect(content).toHaveAttribute("aria-selected", "false");
  await box(page).press("ArrowUp");
  await expect(content).toHaveAttribute("aria-selected", "true");
  await box(page).press("Enter");
  await expect(page).toHaveURL(new RegExp(`${noteUrl}$`));

  // Escape schließt, der Fokus geht zurück.
  await page.getByTestId("sidebar-search").click();
  await expect(switcher(page)).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(switcher(page)).toBeHidden();
  await expect(page.getByTestId("sidebar-search")).toBeFocused();

  // Volltextsuche aus der letzten Zeile.
  await openWithKeys(page);
  await box(page).fill("Therme");
  await box(page).press("ArrowUp");
  await box(page).press("Enter");
  await expect(page).toHaveURL(/\/suche\?q=Therme$/);

  // Zweite Person: weder Projekt noch Notiz.
  await other.goto("/");
  await openWithKeys(other);
  const response = other.waitForResponse((r) => r.url().includes("/api/schnellwechsler") && r.url().includes(encodeURIComponent(tag)));
  await box(other).fill(tag);
  expect((await (await response).json()).items).toEqual([]);
  const otherList = other.getByRole("listbox", { name: "Treffer" });
  await expect(otherList.getByRole("option")).toHaveText([`In allen Inhalten suchen: „${tag}“`]);
  await other.context().close();

  // Ohne Sitzung: 401.
  const anon = await browser.newContext();
  expect((await anon.request.get(new URL("/api/schnellwechsler?q=abc", page.url()).toString())).status()).toBe(401);
  await anon.close();
});

test("Im Notiz-Editor hat Strg+K Vorrang (Link einfügen); „/“ öffnet außerhalb von Feldern", async ({ page }) => {
  await loginAsAdmin(page);
  await createProject(page, `Editor ${uid()}`);
  await page.goto(`${page.url()}/notizen/neu`);
  await page.getByLabel("Titel").fill("Mit Link");
  await fillNote(page, "Wort");
  const src = await noteSource(page);
  await src.click();
  await page.keyboard.press("ControlOrMeta+a");
  await page.keyboard.press("Control+k");
  await expect(switcher(page)).toBeHidden();
  await expect.poll(() => noteText(page)).toContain("](");

  // Im Titelfeld bleibt „/“ ein Zeichen.
  await page.getByLabel("Titel").fill("a/b");
  await expect(page.getByLabel("Titel")).toHaveValue("a/b");
  await expect(switcher(page)).toBeHidden();

  // Außerhalb von Feldern öffnet „/“.
  await page.goto("/");
  await page.locator("main h1").first().click();
  await page.keyboard.press("/");
  await expect(switcher(page)).toBeVisible();
});

test.describe("Handy", () => {
  const pixel = devices["Pixel 7"];
  test.use({ viewport: { width: 390, height: 844 }, userAgent: pixel.userAgent, deviceScaleFactor: 2, isMobile: true, hasTouch: true });

  test("Lupe öffnet den Schnellwechsler als Vollbild", async ({ page }) => {
    await loginAsAdmin(page);
    await page.getByTestId("mobile-search").tap();
    await expect(switcher(page)).toBeVisible();
    const size = (await switcher(page).boundingBox())!;
    expect(size.width).toBeGreaterThanOrEqual(389);
    expect(size.height).toBeGreaterThanOrEqual(800);
    await box(page).fill("Transfer");
    await page.getByRole("option", { name: /^Transfer/ }).first().tap();
    await expect(page).toHaveURL(/\/transfer$/);
    await expect(switcher(page)).toBeHidden();
  });
});
