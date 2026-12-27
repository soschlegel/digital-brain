/**
 * Ortswahl (`PlacePicker`, docs/komponenten/oberflaeche.md#ortswahl):
 * Verschieben per Suche und per Baum, Tastatur, „Zuletzt benutzt“,
 * archiviertes Ziel nicht wählbar, Schnellnotiz, Teilen-Ziel, Handy-Ebenen,
 * ohne JavaScript das native `<select>`.
 */
import { devices, expect, test, type Page } from "@playwright/test";

import { fillNote } from "./support/editor";
import { acceptDialogs, createProject, createTopic, freshUser, loginAsAdmin, openMoreMenu, openSettings, pickPlace, uid } from "./support/helpers";

async function newNote(page: Page, projectUrl: string, title: string) {
  await page.goto(`${projectUrl}/notizen/neu`);
  await page.getByLabel("Titel").fill(title);
  await fillNote(page, "Inhalt");
  await page.getByRole("button", { name: "Anlegen" }).click();
  await expect(page.getByTestId("note-title")).toHaveText(title);
}

test("Verschieben per Suche, per Baum und per Tastatur; „Zuletzt benutzt“; archiviertes Ziel fehlt", async ({ page: admin, browser }) => {
  test.setTimeout(150_000);
  // Eigene Person: „Zuletzt benutzt“ zeigt fünf Orte je Konto — beim gemeinsamen Admin verdrängen Besuche paralleler Specs den eigenen.
  const { user: page } = await freshUser(admin, browser, "ortswahl");
  acceptDialogs(page);
  const id = uid();
  const a = `E2E Ort A ${id}`;
  const b = `E2E Ort B ${id}`;
  const c = `E2E Ort C ${id}`;
  await createProject(page, c);
  const urlC = page.url();
  await createTopic(page, `Kiste ${id}`);
  await createProject(page, b);
  const urlB = page.url();
  await createTopic(page, `Garten ${id}`);
  await createTopic(page, `Keller ${id}`);
  await createProject(page, a);
  const urlA = page.url();

  // Suche: Topic-Name tippen, Treffer hervorgehoben, wählen.
  await newNote(page, urlA, `Suche ${id}`);
  await openMoreMenu(page);
  await page.getByTestId("move-note-target-button").click();
  await page.getByTestId("move-note-target-search").fill(`garten ${id}`);
  const hit = page.getByTestId("move-note-target-tree").locator(`[data-label="${b} › Garten ${id}"]`);
  await expect(hit.locator("mark").first()).toBeVisible();
  await hit.click();
  await expect(page.getByTestId("move-note-target-button")).toContainText(`${b} › Garten ${id}`);
  await page.getByRole("button", { name: "Verschieben" }).click();
  await expect(page).toHaveURL(/\/topics\/garten-[a-z0-9]+\/notizen\//);

  // Baum: Projekt aufklappen, Topic wählen.
  await newNote(page, urlA, `Baum ${id}`);
  await openMoreMenu(page);
  await page.getByTestId("move-note-target-button").click();
  const tree = page.getByTestId("move-note-target-tree");
  const projectRow = tree.locator(`[data-testid="picker-project"][data-name="${b}"]`);
  // Zugeklappt, außer B ist zufällig der vorausgewählte Ort.
  if ((await projectRow.getAttribute("aria-expanded")) === "false") await projectRow.click();
  await expect(projectRow).toHaveAttribute("aria-expanded", "true");
  await tree.locator(`[data-label="${b} › Keller ${id}"]`).click();
  await page.getByRole("button", { name: "Verschieben" }).click();
  await expect(page).toHaveURL(/\/topics\/keller-[a-z0-9]+\/notizen\//);

  // Tastatur: Enter öffnet, Tippen sucht, Pfeile, Enter wählt, Escape schließt — Fokus zurück auf den Knopf.
  await newNote(page, urlA, `Tastatur ${id}`);
  await openMoreMenu(page);
  const button = page.getByTestId("move-note-target-button");
  await button.focus();
  await page.keyboard.press("Enter");
  const search = page.getByTestId("move-note-target-search");
  await expect(search).toBeFocused();
  await page.keyboard.type(`kiste ${id}`);
  await page.keyboard.press("ArrowDown");
  await page.keyboard.press("Enter");
  await expect(button).toBeFocused();
  await expect(button).toContainText(`${c} › Kiste ${id}`);
  await page.keyboard.press("Enter");
  await expect(search).toBeFocused();
  await page.keyboard.press("Escape");
  await expect(button).toBeFocused();
  await expect(page.getByTestId("move-note-target-panel")).toHaveCount(0);

  // „Zuletzt benutzt“: zuletzt besuchter Ort steht oben.
  await page.goto(`${urlB}/topics/garten-${id}`);
  await page.waitForLoadState("networkidle");
  await page.goto(urlA);
  await page.goto(`${urlA}/notizen`);
  await page.getByRole("link", { name: `Tastatur ${id}` }).click();
  await openMoreMenu(page);
  await page.getByTestId("move-note-target-button").click();
  await expect(page.getByTestId("move-note-target-tree").getByText("Zuletzt benutzt")).toBeVisible();
  // Unter „Zuletzt benutzt“ (Zeilen-Id mit „-z-“).
  await expect(page.getByTestId("move-note-target-tree").locator(`[id*="-z-"][data-label="${b} › Garten ${id}"]`)).toBeVisible();
  await page.keyboard.press("Escape");

  // Archiviertes Projekt ist kein Ziel.
  await page.goto(urlC);
  await openSettings(page, "Profil");
  await page.getByTestId("project-archive").getByRole("button", { name: "Archivieren" }).click();
  await expect(page.getByTestId("archived-notice")).toBeVisible();
  await page.goto(`${urlA}/notizen`);
  await page.getByRole("link", { name: `Tastatur ${id}` }).click();
  await openMoreMenu(page);
  await page.getByTestId("move-note-target-button").click();
  await page.getByTestId("move-note-target-search").fill(c);
  // Nur Zeilen des archivierten Projekts zählen: Die Suche trifft wortweise, und das „C“ kann auch in der zufälligen Kennung eines anderen Projekts vorkommen.
  await expect(page.getByTestId("move-note-target-tree").locator(`[data-label^="${c}"]`)).toHaveCount(0);
  await page.context().close();
});

test("Schnellnotiz und Teilen-Ziel schreiben in dasselbe Feld wie bisher", async ({ page }) => {
  await loginAsAdmin(page);
  const id = uid();
  const name = `E2E Ort Notiz ${id}`;
  await createProject(page, name);
  await createTopic(page, "Eingang");

  await page.goto("/");
  const form = page.getByTestId("quick-note");
  await form.getByLabel("Text").fill(`Gedanke ${id}`);
  await pickPlace(form, "Ablegen in", name, "Eingang");
  await form.getByRole("button", { name: "Notiz anlegen" }).click();
  await expect(page.getByTestId("quick-note-done")).toBeVisible();
  // Ziel wird gemerkt.
  await page.goto("/");
  await expect(page.getByTestId("quick-note-target-button")).toContainText(`${name} › Eingang`);

  const share = new FormData();
  for (const [k, v] of Object.entries({ title: "", text: `Geteilt ${id}`, url: "" })) share.append(k, v);
  const r = await page.request.post("/api/teilen", { multipart: share, maxRedirects: 0 });
  await page.goto(r.headers().location);
  await pickPlace(page, "Ablegen in", name);
  await page.getByRole("button", { name: "Als Notiz ablegen" }).click();
  await expect(page.getByTestId("note-title")).toHaveText(`Geteilt ${id}`);
  await expect(page).not.toHaveURL(/\/topics\//);
});

test("ohne JavaScript: natives <select> mit denselben Feldnamen", async ({ page, browser }) => {
  await loginAsAdmin(page);
  const ctx = await browser.newContext({ javaScriptEnabled: false, storageState: await page.context().storageState() });
  const noJs = await ctx.newPage();
  {
    await noJs.goto("/");
    const select = noJs.locator("select#quick-note-target");
    await expect(select).toBeVisible();
    await expect(select).toHaveAttribute("name", "target");
    await expect(noJs.locator("[data-place-picker]")).toHaveCount(0);
  }
  await ctx.close();
});

test("Im begrenzten Menü „Mehr“ (1280×720) ist die geöffnete Ortswahl ganz zu sehen", async ({ page }) => {
  await loginAsAdmin(page);
  const id = uid();
  await createProject(page, `E2E Ort Menü ${id}`);
  const url = page.url();
  for (const t of ["a", "b", "c", "d", "e", "f"]) {
    await page.goto(url);
    await createTopic(page, `Fach ${t}`);
  }
  await newNote(page, url, `Menü ${id}`);
  await page.setViewportSize({ width: 1280, height: 720 });
  await openMoreMenu(page);
  await page.getByTestId("move-note-target-button").click();
  const panel = page.getByTestId("move-note-target-panel");
  await expect(panel).toBeVisible();
  const menu = page.getByTestId("content-more").locator("> div");
  const bottom = async (l: typeof menu) => {
    const b = (await l.boundingBox())!;
    return b.y + b.height;
  };
  expect(await bottom(panel)).toBeLessThanOrEqual(await bottom(menu));
});

test.describe("Handy", () => {
  const pixel = devices["Pixel 7"];
  test.use({ viewport: { width: 360, height: 740 }, userAgent: pixel.userAgent, deviceScaleFactor: pixel.deviceScaleFactor, isMobile: true, hasTouch: true });

  test("Vollbild-Blatt mit Ebenen (Projekt → Topic), großes Suchfeld, kein Überlaufen", async ({ page }) => {
    await loginAsAdmin(page);
    const id = uid();
    const name = `E2E Ort Handy ${id}`;
    await createProject(page, name);
    await createTopic(page, `Fach ${id}`);
    const share = new FormData();
    for (const [k, v] of Object.entries({ title: "", text: `Mobil ${id}`, url: "" })) share.append(k, v);
    const r = await page.request.post("/api/teilen", { multipart: share, maxRedirects: 0 });
    await page.goto(r.headers().location);

    await page.getByTestId("share-target-button").tap();
    const panel = page.getByTestId("share-target-panel");
    await expect(panel).toBeVisible();
    const box = await panel.boundingBox();
    expect(box?.width).toBeGreaterThanOrEqual(350);
    // Mit dem Finger: Fokus auf der Liste, nicht im Suchfeld (keine Tastatur über „Zuletzt benutzt“).
    await expect(page.getByTestId("share-target-tree")).toBeFocused();
    await expect(page.getByTestId("share-target-search")).not.toBeFocused();
    await expect(page.getByTestId("share-target-tree")).toHaveAttribute("aria-activedescendant", /.+/);
    // Tipp ins Suchfeld: erst dann sucht man (und die Tastatur käme).
    await page.getByTestId("share-target-search").tap();
    await expect(page.getByTestId("share-target-search")).toBeFocused();
    // Ebene 1: Projekte; antippen → Ebene 2 mit „Alle Projekte“ zurück.
    await panel.locator(`[data-testid="picker-project"][data-name="${name}"]`).tap();
    await expect(panel.getByTestId("picker-back")).toBeVisible();
    await panel.locator(`[data-label="${name} › Fach ${id}"]`).tap();
    await expect(page.getByTestId("share-target-panel")).toHaveCount(0);
    await expect(page.getByTestId("share-target-button")).toContainText(`Fach ${id}`);
    const m = await page.evaluate(() => ({ sw: document.documentElement.scrollWidth, cw: document.documentElement.clientWidth }));
    expect(m.sw).toBeLessThanOrEqual(m.cw);
    await page.getByRole("button", { name: "Als Notiz ablegen" }).tap();
    await expect(page.getByTestId("note-title")).toHaveText(`Mobil ${id}`);
  });
});
