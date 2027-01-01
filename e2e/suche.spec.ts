import { expect, test, type Page } from "@playwright/test";

import { fillNote } from "./support/editor";
import { createProject, inviteUser, loggedInPage, loginAsAdmin, openProjectId, pickPlace, uid } from "./support/helpers";

async function searchFor(page: Page, query: string, projectName?: string) {
  await page.goto("/suche");
  await page.getByRole("searchbox", { name: "Suchanfrage" }).fill(query);
  if (projectName) await pickPlace(page, "Ort", projectName);
  await page.getByRole("button", { name: "Suchen" }).click();
}

test("Suche findet Notiz- und Dateiinhalt nach Bedeutung; Nutzer ohne Recht findet nichts", async ({ page, browser }) => {
  test.setTimeout(180_000);
  await loginAsAdmin(page);
  const project = `E2E Suche ${uid()}`;
  await createProject(page, project);
  const projectUrl = page.url();
  const projectId = await openProjectId(page);

  // Notiz
  await page.goto(`${projectUrl}/notizen/neu`);
  await page.getByLabel("Titel").fill("Fütterung der Katze");
  await fillNote(page, "Unsere Katze Minka bekommt jeden Morgen um sieben Uhr Trockenfutter und frisches Wasser.");
  await page.getByRole("button", { name: "Anlegen" }).click();
  await expect(page.getByTestId("note-title")).toHaveText("Fütterung der Katze");

  // Datei
  await page.goto(`${projectUrl}/dateien`);
  await page.getByTestId("file-dropzone").locator("input[type=file]:not([capture])").setInputFiles({
    name: "haustechnik.txt",
    mimeType: "text/plain",
    buffer: Buffer.from("Die Heizung im Keller wird jedes Jahr im Oktober vom Techniker gewartet und entlüftet."),
  });
  await expect(page.getByTestId("file-row-haustechnik.txt")).toBeVisible();

  // Warten, bis beides indexiert ist (Seiten laden sich selbst neu)
  await expect(page.getByTestId("index-status").first()).toHaveAttribute("data-state", "INDEXED", { timeout: 90_000 });
  await page.goto(`${projectUrl}/notizen`);
  await expect(page.getByTestId("index-status").first()).toHaveAttribute("data-state", "INDEXED", { timeout: 90_000 });

  // Lädt das Modell noch, liefert die Suche nur Worttreffer (`textOnly`) — sinngemäße Fragen erst danach stellen.
  await expect
    .poll(async () => ((await (await page.request.get("/api/search?q=Aufwärmen&limit=1")).json()) as { textOnly: boolean }).textOnly, { timeout: 60_000 })
    .toBe(false);

  // Sinngemäße Fragen (andere Wörter als im Text)
  await searchFor(page, "Wann bekommt das Haustier sein Essen?", project);
  const first = page.getByTestId("search-hit").first();
  await expect(first.getByTestId("search-hit-title")).toHaveText("Fütterung der Katze");
  await expect(first).toContainText("Trockenfutter");
  await expect(page.getByTestId("search-text-only")).toHaveCount(0);
  // Rangangaben stehen hinter „Details“
  await expect(first.getByTestId("search-hit-details")).toBeHidden();
  await first.getByText("Details", { exact: true }).click();
  await expect(first.getByTestId("search-hit-details")).toContainText("Relevanz");

  await searchFor(page, "Wann kommt der Handwerker zur Wartung der Heizungsanlage?", project);
  await expect(page.getByTestId("search-hit").first().getByTestId("search-hit-title")).toHaveText("haustechnik.txt");
  // Sprung zur Quelle
  await page.getByTestId("search-hit").first().getByTestId("search-hit-title").click();
  await expect(page.getByTestId("file-title")).toHaveText("haustechnik.txt");

  // Filter Quellart: nur Notizen
  await page.goto(`/suche?q=${encodeURIComponent("Heizung Wartung")}&typ=NOTE`);
  await expect(page.getByTestId("search-hit").getByRole("link", { name: "haustechnik.txt" })).toHaveCount(0);

  // API mit Sitzung, im eigenen Projekt: „für“ und „die“ stehen auch in den Texten anderer Specs, und es gibt nur fünf Plätze.
  const api = await page.request.get(`/api/search?q=${encodeURIComponent("Futter für die Katze")}&projectId=${projectId}&limit=5`);
  expect(api.status()).toBe(200);
  const body = (await api.json()) as { hits: Array<{ title: string; sourceType: string; href: string }> };
  expect(body.hits.some((h) => h.title === "Fütterung der Katze" && h.sourceType === "NOTE")).toBe(true);
  // Völlig unpassende Fragen liefern nichts statt beliebiger nächster
  // Nachbarn (Ähnlichkeitsschwelle, lib/rag/search.ts).
  for (const q of ["Wer ist der Präsident von Brasilien?", "Börsenkurs der Telekom-Aktie"]) {
    await searchFor(page, q, project);
    await expect(page.getByTestId("search-empty")).toBeVisible();
  }

  const anonymous = await browser.newContext();
  expect((await anonymous.request.get("/api/search?q=Katze")).status()).toBe(401);
  await anonymous.close();

  // Zweiter Nutzer ohne Recht: keine Treffer, auch nicht über die API
  const email = `sucher-${uid()}@example.test`;
  await inviteUser(page, email);
  const other = await loggedInPage(browser, email);
  await searchFor(other, "Wann bekommt das Haustier sein Essen?");
  await expect(other.getByTestId("search-empty")).toBeVisible();
  const otherApi = await other.request.get(`/api/search?q=${encodeURIComponent("Katze Minka Trockenfutter")}`);
  expect(((await otherApi.json()) as { hits: unknown[] }).hits).toEqual([]);
});

test("Trefferliste: Auszug ohne Markdown, Suchwort hervorgehoben, Fundstellen einer Notiz gebündelt mit Sprungziel", async ({ page }) => {
  test.setTimeout(150_000);
  await loginAsAdmin(page);
  const project = `E2E Suche Auszug ${uid()}`;
  await createProject(page, project);
  const projectUrl = page.url();
  const projectId = await openProjectId(page);
  await page.goto(`${projectUrl}/notizen/neu`);
  await page.getByLabel("Titel").fill("Pflanzenpflege");
  await fillNote(
    page,
    "# Wintergarten\n\nDer **Zitronenbaum** steht im _Wintergarten_.\n\n## Gießen\n\n- [ ] Zitronenbaum zweimal pro Woche gießen\n\n```mermaid\ngraph TD\n  Kanne-->Topf\n```\n",
  );
  await page.getByRole("button", { name: "Anlegen" }).click();
  await expect(page.getByTestId("note-title")).toHaveText("Pflanzenpflege");
  const noteUrl = page.url();
  await expect(page.getByTestId("index-status").first()).toHaveAttribute("data-state", "INDEXED", { timeout: 90_000 });

  await page.goto(`/suche?q=${encodeURIComponent("Zitronenbaum")}&projekt=${projectId}`);
  // Eine Karte für die Notiz, die zweite Fundstelle als kurze Zeile darin
  const card = page.getByTestId("search-hit");
  await expect(card).toHaveCount(1);
  await expect(card.getByTestId("search-hit-title")).toHaveText("Pflanzenpflege");
  const more = card.getByTestId("search-hit-more").getByRole("link");
  await expect(more).toHaveCount(1);
  const text = (await card.innerText()).replace(/\s+/g, " ");
  expect(text).not.toMatch(/\*\*|- \[ \]|graph TD|^#|_Wintergarten_/);
  await expect(card.locator("mark").first()).toHaveText(/zitronenbaum/i);
  // Sprungziel: Anker der Überschrift in der gelesenen Notiz
  const href = (await more.getAttribute("href"))!;
  expect(href).toMatch(/#abschnitt-(wintergarten|giessen)$/);
  await more.click();
  await expect(page).toHaveURL(`${noteUrl}${href.slice(href.indexOf("#"))}`);
  await expect(page.locator(href.slice(href.indexOf("#")))).toBeVisible();
});

test.describe("Handy", () => {
  test.use({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });

  test("Filter stehen hinter „Filter“, gesetzte Filter als Kurztext", async ({ page }) => {
    await loginAsAdmin(page);
    await page.goto("/suche?q=Wartung&f=1&typ=NOTE");
    const toggle = page.getByTestId("search-filter-toggle");
    await expect(toggle).toHaveAttribute("aria-expanded", "false");
    await expect(page.getByTestId("search-filters")).toBeHidden();
    // „ohne Archiv“ (Haken fehlt im abgeschickten Formular) und die Quellart.
    await expect(page.getByTestId("search-filter-summary")).toHaveText("ohne Archiv · Notizen");
    await toggle.tap();
    await expect(toggle).toHaveAttribute("aria-expanded", "true");
    await expect(page.getByTestId("search-include-archive")).toBeVisible();
    await expect(page.getByTestId("search-include-archive")).not.toBeChecked();
  });
});

test.describe("Treffer beim Laden der Seite", () => {
  // Der Service Worker lieferte die Skripte sonst an `page.route` vorbei.
  test.use({ serviceWorkers: "block" });

  test("bleiben stehen, wenn die Ortswahl die beiden Auswahlfelder ersetzt; ein Klick währenddessen wirkt (Issue #196)", async ({ page }) => {
    test.setTimeout(180_000);
    await loginAsAdmin(page);
    // Lange Namen machten die Felder so breit, dass sie umbrachen.
    await createProject(page, `E2E Suche ruhig mit einem ziemlich langen Projektnamen ${uid()}`);
    const title = `Ruhig ${uid()}`;
    await page.goto(`${page.url()}/notizen/neu`);
    await page.getByLabel("Titel").fill(title);
    await fillNote(page, "Dieser Treffer springt nicht.");
    await page.getByRole("button", { name: "Anlegen" }).click();
    await expect(page.getByTestId("note-title")).toHaveText(title);
    await expect(page.getByTestId("index-status").first()).toHaveAttribute("data-state", "INDEXED", { timeout: 90_000 });

    const hit = page.getByTestId("search-hit-title").filter({ hasText: title });
    for (const width of [390, 768, 1024, 1280, 1920]) {
      await page.setViewportSize({ width, height: 900 });
      let release = () => {};
      const released = new Promise<void>((resolve) => (release = resolve));
      await page.route("**/_next/static/chunks/*.js*", async (route) => {
        await released;
        await route.continue();
      });
      await page.goto(`/suche?q=${encodeURIComponent(title)}`, { waitUntil: "commit" });
      await expect(hit).toBeVisible();
      // Stil geladen und noch ohne JavaScript, sonst prüft der Test nichts.
      await expect(page.locator("#search-project")).toHaveCSS("border-radius", "8px");
      await expect(page.getByTestId("search-place")).toHaveCount(0);
      const before = (await hit.boundingBox())!;
      await page.mouse.move(before.x + before.width / 2, before.y + before.height / 2);
      await page.mouse.down();
      release();
      await expect(page.getByTestId("search-place")).toHaveCount(1);
      expect((await hit.boundingBox())!.y, `Lage des Treffers bei ${width} px`).toBe(before.y);
      await page.mouse.up();
      await expect(page.getByTestId("note-title")).toHaveText(title);
      await page.unrouteAll({ behavior: "wait" });
    }
  });
});
