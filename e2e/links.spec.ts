/**
 * Links sammeln (docs/komponenten/links.md): Schnellfeld, Doppel-Hinweis,
 * gefährliche Adresse, Filter, Bearbeiten, Verschieben, Löschen; Übersicht,
 * Schnellnotiz „Als Link speichern“, Suche; zweiter Nutzer ohne Recht;
 * Teilen-Ziel; Mobilprofil (Reiter erreichbar, kein waagerechtes Scrollen).
 */
import { devices, expect, test, type Page } from "@playwright/test";

import { acceptDialogs, createProject, createTopic, formAlert, inviteUser, loggedInPage, loginAsAdmin, uid, expand, openMoreMenu } from "./support/helpers";

async function saveLink(page: Page, url: string, opts: { title?: string; description?: string } = {}) {
  await expand(page, "new-bookmark");
  await page.locator("#bookmark-url").fill(url);
  if (opts.title || opts.description) {
    const title = page.locator("#bookmark-title");
    if (!(await title.isVisible())) await page.getByText("Titel und Beschreibung").click();
    if (opts.title) await title.fill(opts.title);
    if (opts.description) await page.locator("#bookmark-description").fill(opts.description);
  }
  await page.getByRole("button", { name: "Link speichern" }).click();
}

function item(page: Page, title: string) {
  return page.getByTestId("bookmark-item").filter({ has: page.getByRole("link", { name: title, exact: true }) });
}

test("Links: anlegen, Doppel, filtern, bearbeiten, verschieben, Übersicht, Suche, fremder Nutzer, löschen", async ({ page, browser }) => {
  test.setTimeout(180_000);
  acceptDialogs(page);
  await loginAsAdmin(page);
  const project = `E2E Links ${uid()}`;
  await createProject(page, project);
  const projectUrl = page.url();
  await createTopic(page, "Lesestoff");

  // Reiter nach „Notizen“ und „Aufgaben“
  await expect(page.getByRole("navigation", { name: "Bereiche" }).getByRole("link")).toHaveText(["Übersicht", "Notizen", "Aufgaben", "Links", "Dateien", "Grafiken", "Repos", "Profil", "Mitglieder", "KI-Auswertung", "Export und Sicherung"]);
  await page.getByRole("link", { name: "Links", exact: true }).click();
  await expect(page).toHaveURL(`${projectUrl}/links`);
  await expect(page.getByTestId("bookmarks-empty")).toBeVisible();
  await expect(page.getByTestId("help-link")).toHaveAttribute("href", "/hilfe/notizen#links-sammeln");
  await expect(page.locator("#bookmark-url")).toHaveAttribute("inputmode", "url");

  // Nur die Adresse: Titel aus Host + Pfad, externer Link in neuem Tab
  await saveLink(page, "HTTPS://Example.org/garten/tomaten#pflege");
  await expect(page.getByTestId("bookmark-saved")).toContainText("example.org/garten/tomaten");
  const first = item(page, "example.org/garten/tomaten");
  await expect(first).toBeVisible();
  await expect(first.getByTestId("bookmark-host")).toHaveText("example.org");
  const ext = first.getByRole("link", { name: "example.org/garten/tomaten", exact: true });
  await expect(ext).toHaveAttribute("href", "https://example.org/garten/tomaten#pflege");
  await expect(ext).toHaveAttribute("target", "_blank");
  await expect(ext).toHaveAttribute("rel", "noopener noreferrer");

  // Gleiche Adresse noch einmal: Hinweis mit Link auf den vorhandenen, nichts angelegt
  await saveLink(page, "https://example.org/garten/tomaten#pflege");
  const dup = page.getByTestId("bookmark-duplicate");
  await expect(dup).toBeVisible();
  await expect(page.locator("#bookmark-url")).toHaveValue("https://example.org/garten/tomaten#pflege");
  await expect(page.getByTestId("bookmark-item")).toHaveCount(1);
  await dup.getByRole("link", { name: /öffnen/ }).click();
  await expect(page.getByTestId("bookmark-title")).toHaveText("example.org/garten/tomaten");
  await page.goBack();

  // Gefährliche Adresse und Zugangsdaten: abgelehnt
  await page.goto(`${projectUrl}/links`);
  await saveLink(page, "javascript:alert(1)");
  await expect(formAlert(page)).toContainText("Nur http:// und https://");
  await saveLink(page, "https://name:geheim@example.org/");
  await expect(formAlert(page)).toContainText("Zugangsdaten");
  await expect(page.getByTestId("bookmark-item")).toHaveCount(1);

  // Mit Titel und Beschreibung; eingeschleustes HTML bleibt Text
  await page.goto(`${projectUrl}/links`);
  await saveLink(page, "example.org/kompost", { title: "Kompost anlegen", description: "Schichten <b>nicht</b> zu dick, regelmäßig umsetzen." });
  const kompost = item(page, "Kompost anlegen");
  await expect(kompost).toContainText("Schichten <b>nicht</b> zu dick");
  await expect(kompost.locator("b")).toHaveCount(0);
  await expect(kompost.getByRole("link", { name: "Kompost anlegen", exact: true })).toHaveAttribute("href", "https://example.org/kompost");

  // Filter
  await page.getByRole("searchbox", { name: "Links filtern" }).fill("umsetzen");
  await page.getByRole("button", { name: "Filtern" }).click();
  await expect(page.getByTestId("bookmark-item")).toHaveCount(1);
  await expect(kompost).toBeVisible();
  await page.getByRole("link", { name: "Alle", exact: true }).click();
  await expect(page.getByTestId("bookmark-item")).toHaveCount(2);

  // Bearbeiten
  await kompost.getByRole("link", { name: "Details zu Kompost anlegen" }).click();
  await expect(page.getByTestId("bookmark-title")).toHaveText("Kompost anlegen");
  await expect(page.getByTestId("bookmark-detail-host")).toHaveText("example.org");
  await page.locator("#edit-bookmark-title").fill("Kompost richtig anlegen");
  await page.getByRole("button", { name: "Speichern", exact: true }).click();
  await expect(page.getByRole("status").filter({ hasText: "Gespeichert." })).toBeVisible();
  await expect(page.getByTestId("bookmark-title")).toHaveText("Kompost richtig anlegen");

  // Verschieben ins Topic (im Menü „Mehr“)
  await openMoreMenu(page);
  await page.getByLabel("Ziel").selectOption({ label: "Topic: Lesestoff" });
  await page.getByRole("button", { name: "Verschieben" }).click();
  await expect(page).toHaveURL(new RegExp(`${projectUrl}/topics/lesestoff/links/[a-z0-9]+$`));
  const detailUrl = page.url();
  await expect(page.getByTestId("bookmark-title")).toHaveText("Kompost richtig anlegen");

  // Übersicht: unter „Zuletzt geändert“, Link führt zum Eintrag in der App
  await page.goto("/");
  const recent = page.getByTestId("recent-item").filter({ hasText: "Kompost richtig anlegen" });
  await expect(recent).toHaveAttribute("data-kind", "BOOKMARK");
  await expect(recent.getByRole("link", { name: "Kompost richtig anlegen" })).toHaveAttribute("href", new URL(detailUrl).pathname);

  // Schnellnotiz mit reiner Adresse → „Als Link speichern“
  await page.locator("#quick-note-content").fill("https://example.org/rezept/brot");
  await page.locator("#quick-note-target").selectOption({ label: project });
  await page.getByRole("button", { name: "Als Link speichern" }).click();
  await expect(page.getByTestId("quick-note-done")).toContainText("example.org/rezept/brot");
  await page.locator("#quick-note-content").fill("Text mit https://example.org/x drin");
  await expect(page.getByRole("button", { name: "Als Link speichern" })).toHaveCount(0);
  await page.locator("#quick-note-content").fill("");
  await page.goto(`${projectUrl}/links`);
  await expect(item(page, "example.org/rezept/brot")).toBeVisible();

  // Suche (wartet auf den Index)
  await page.goto(detailUrl);
  await expect(page.getByTestId("index-status")).toHaveAttribute("data-state", "INDEXED", { timeout: 90_000 });
  await page.goto(`/suche?q=${encodeURIComponent("Kompost richtig anlegen")}&typ=BOOKMARK`);
  await expect(page.getByLabel("Links", { exact: true })).toBeChecked();
  const hit = page.getByTestId("search-hit").first();
  await expect(hit).toContainText("Links");
  await hit.getByRole("link", { name: "Kompost richtig anlegen" }).click();
  await expect(page).toHaveURL(detailUrl);

  // Zweiter Nutzer ohne Recht sieht nichts
  const email = `links-fremd-${uid()}@example.test`;
  await inviteUser(page, email);
  const other = await loggedInPage(browser, email);
  await other.goto(detailUrl);
  await expect(other.getByRole("heading", { name: "Nicht gefunden" })).toBeVisible();
  await other.goto(`${projectUrl}/links`);
  await expect(other.getByRole("heading", { name: "Nicht gefunden" })).toBeVisible();
  await other.goto(`/suche?q=${encodeURIComponent("Kompost richtig anlegen")}`);
  await expect(other.getByTestId("search-empty")).toBeVisible();
  await other.goto("/");
  await expect(other.getByTestId("recent-item").filter({ hasText: "Kompost" })).toHaveCount(0);
  await other.context().close();

  // Löschen
  await page.goto(detailUrl);
  await openMoreMenu(page);
  await page.getByRole("button", { name: "Link löschen" }).click();
  await expect(page).toHaveURL(`${projectUrl}/topics/lesestoff/links`);
  await expect(page.getByTestId("bookmarks-empty")).toBeVisible();
});

test("Teilen-Ziel: geteilte Adresse als Link speichern, zweites Mal öffnet den vorhandenen", async ({ page }) => {
  await loginAsAdmin(page);
  const project = `E2E Links teilen ${uid()}`;
  await createProject(page, project);
  const share = async () => {
    const form = new FormData();
    for (const [k, v] of Object.entries({ title: "Brotrezept", text: "", url: "https://example.org/brot" })) form.append(k, v);
    const r = await page.request.post("/api/teilen", { multipart: form, maxRedirects: 0 });
    expect(r.status()).toBe(303);
    await page.goto(r.headers().location);
  };

  await share();
  const box = page.getByTestId("share-as-link");
  await expect(box).toContainText("https://example.org/brot");
  await box.getByLabel("Speichern in").selectOption({ label: project });
  await expect(box.getByLabel("Titel des Links")).toHaveValue("Brotrezept");
  await box.getByRole("button", { name: "Als Link speichern" }).click();
  await expect(page).toHaveURL(/\/links\/[a-z0-9]+$/);
  await expect(page.getByTestId("bookmark-title")).toHaveText("Brotrezept");
  const first = page.url();

  await share();
  await page.getByTestId("share-as-link").getByLabel("Speichern in").selectOption({ label: project });
  await page.getByTestId("share-as-link").getByRole("button", { name: "Als Link speichern" }).click();
  await expect(page).toHaveURL(`${first}?hinweis=schon`);
  await expect(page.getByTestId("bookmark-notice")).toContainText("schon gespeichert");

  // Text ohne Adresse: kein „Als Link speichern“
  const form = new FormData();
  for (const [k, v] of Object.entries({ title: "", text: "Nur ein Gedanke", url: "" })) form.append(k, v);
  const r = await page.request.post("/api/teilen", { multipart: form, maxRedirects: 0 });
  await page.goto(r.headers().location);
  await expect(page.getByTestId("share-confirm")).toBeVisible();
  await expect(page.getByTestId("share-as-link")).toHaveCount(0);

  // Adresse mitten im Text (so teilen Shop-Apps): Link mit dem Rest als Beschreibung
  const shop = new FormData();
  for (const [k, v] of Object.entries({ title: "Dieses Angebot ansehen", text: "Angebot: Hörbox Bundle, Himmelblau https://example.org/d/08aCB", url: "" })) shop.append(k, v);
  const r2 = await page.request.post("/api/teilen", { multipart: shop, maxRedirects: 0 });
  await page.goto(r2.headers().location);
  const box2 = page.getByTestId("share-as-link");
  await expect(box2).toContainText("https://example.org/d/08aCB");
  await box2.getByLabel("Speichern in").selectOption({ label: project });
  await box2.getByRole("button", { name: "Als Link speichern" }).click();
  await expect(page).toHaveURL(/\/links\/[a-z0-9]+$/);
  await expect(page.getByTestId("bookmark-title")).toHaveText("Dieses Angebot ansehen");
  await expect(page.getByText("Angebot: Hörbox Bundle, Himmelblau").first()).toBeVisible();
});

test.describe("Mobil", () => {
  const pixel = devices["Pixel 7"];
  test.use({ viewport: { width: 360, height: 740 }, userAgent: pixel.userAgent, deviceScaleFactor: pixel.deviceScaleFactor, isMobile: true, hasTouch: true });

  test("Reiter erreichbar, Treffflächen, 16-px-Eingabe, kein waagerechtes Scrollen", async ({ page }) => {
    await loginAsAdmin(page);
    const project = `E2E Links mobil ${uid()}`;
    await createProject(page, project);
    const projectUrl = page.url();

    const tab = page.getByRole("navigation", { name: "Bereiche" }).getByRole("link", { name: "Links", exact: true });
    await expect(tab).toBeVisible();
    expect((await tab.boundingBox())!.height).toBeGreaterThanOrEqual(44);
    await tab.tap();
    await expect(page).toHaveURL(`${projectUrl}/links`);
    await expect(tab).toHaveAttribute("aria-current", "page");
    await expect(tab).toBeInViewport();

    const input = page.locator("#bookmark-url");
    expect(await input.evaluate((el) => parseFloat(getComputedStyle(el).fontSize))).toBeGreaterThanOrEqual(16);
    const long = `https://example.org/${"sehr-langer-pfad-".repeat(12)}ende?parameter=${"x".repeat(80)}`;
    await input.fill(long);
    await page.getByRole("button", { name: "Link speichern" }).tap();
    await expect(page.getByTestId("bookmark-item")).toHaveCount(1);
    await expand(page, "new-bookmark");
    await page.locator("#bookmark-url").fill("https://example.org/kurz");
    await page.getByText("Titel und Beschreibung").tap();
    await page.locator("#bookmark-description").fill("Eine Beschreibung, die etwas länger ist und am Handy umbrechen muss, ohne die Seite zu verbreitern.");
    await page.getByRole("button", { name: "Link speichern" }).tap();
    await expect(page.getByTestId("bookmark-item")).toHaveCount(2);

    const overflow = async (label: string) => {
      const m = await page.evaluate(() => ({ sw: document.documentElement.scrollWidth, cw: document.documentElement.clientWidth }));
      expect(m.sw, `${label}: scrollWidth ${m.sw} > clientWidth ${m.cw}`).toBeLessThanOrEqual(m.cw);
    };
    await overflow("Linkliste");
    const details = page.getByTestId("bookmark-item").first().getByRole("link", { name: /^Details zu/ });
    expect((await details.boundingBox())!.height).toBeGreaterThanOrEqual(44);
    await page.screenshot({ path: test.info().outputPath("links-mobil-liste.png"), fullPage: true });

    await page.getByTestId("bookmark-item").filter({ hasText: "sehr-langer-pfad" }).getByRole("link", { name: /^Details zu/ }).tap();
    await expect(page.getByTestId("bookmark-url")).toContainText("sehr-langer-pfad");
    await overflow("Linkdetail");
    await page.goto("/suche?q=test");
    await overflow("Suche mit Filter Links");
  });
});
