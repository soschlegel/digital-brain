/**
 * Handy und installierbare App (docs/komponenten/mobil-pwa.md):
 * Bedienung im Mobilprofil, Manifest/Service Worker/Offline-Seite und das
 * Teilen-Ziel (POST /api/teilen speichert erst nach Bestätigung).
 *
 * Jeder Test hat einen eigenen Browser-Kontext — der Service Worker startet
 * dort frisch und kann andere Specs nicht verfälschen.
 */
import { existsSync, readdirSync, readFileSync } from "node:fs";
import path from "node:path";

import { devices, expect, request as apiRequest, test, type Page } from "@playwright/test";

import { fillNote } from "./support/editor";
import { createProject, createTopic, devLogin, HOME_URL, inviteUser, loginAsAdmin, pickPlace, sections, uid } from "./support/helpers";

const pixel = devices["Pixel 7"];
test.use({
  viewport: { width: 360, height: 740 },
  userAgent: pixel.userAgent,
  deviceScaleFactor: pixel.deviceScaleFactor,
  isMobile: true,
  hasTouch: true,
});

const BASE = `http://localhost:${process.env.E2E_PORT ?? 3200}`;
/** Ablage des E2E-Servers (scripts/e2e.mjs: data/<db>-files). */
const SHARE_DIR = path.join(process.cwd(), "data", `${process.env.E2E_DATABASE_NAME || "digitalbrain_e2e"}-files`, "teilen");

async function noHorizontalOverflow(page: Page, label: string) {
  const m = await page.evaluate(() => ({ sw: document.documentElement.scrollWidth, cw: document.documentElement.clientWidth }));
  expect(m.sw, `${label}: scrollWidth ${m.sw} > clientWidth ${m.cw}`).toBeLessThanOrEqual(m.cw);
}

async function newUser(page: Page, prefix: string): Promise<string> {
  const email = `${prefix}-${uid()}@example.test`;
  await loginAsAdmin(page);
  await inviteUser(page, email);
  await page.context().clearCookies();
  await devLogin(page, email);
  await expect(page).toHaveURL(HOME_URL);
  return email;
}

/**
 * Ordner der Zwischenablage, in denen `mark` steht (Text in meta.json oder Dateiinhalt), auch halb geschriebene.
 * Nur eigene zählen: Andere Specs teilen gleichzeitig (links, ortswahl, schnelleingang) in denselben Ordner.
 */
function sharedEntries(mark: string): string[] {
  if (!existsSync(SHARE_DIR)) return [];
  return readdirSync(SHARE_DIR).filter((entry) => {
    try {
      return readdirSync(path.join(SHARE_DIR, entry)).some((file) => readFileSync(path.join(SHARE_DIR, entry, file)).includes(mark));
    } catch (err) {
      // Zwischen Auflisten und Lesen kann eine andere Spec ihren Ordner übernommen (gelöscht) haben.
      // (unter Windows meldet ein Ordner, der gerade verschwindet, EPERM oder EBUSY).
      if (["ENOENT", "EPERM", "EBUSY"].includes((err as NodeJS.ErrnoException).code ?? "")) return false;
      throw err;
    }
  });
}

test("Navigation per Daumen, kein waagerechtes Scrollen auf den Hauptseiten", async ({ page }) => {
  await newUser(page, "mobil-nav");
  const name = `Mobil ${uid()}`;
  await createProject(page, name);
  await createTopic(page, "Unterwegs");
  const projectUrl = page.url();

  // Untere Leiste statt Kopfzeilen-Navigation
  const bar = page.getByTestId("bottom-nav");
  await expect(bar).toBeVisible();
  await expect(page.getByRole("navigation", { name: "Hauptnavigation", exact: true })).toBeHidden();
  for (const label of ["Übersicht", "Aufgaben", "Neu", "Notizen"]) {
    const box = await bar.getByRole("link", { name: label }).boundingBox();
    expect(box!.height, label).toBeGreaterThanOrEqual(44);
  }
  // Fünf Einträge, „Neu“ in der Mitte; Transfer und Suche stehen unter „Mehr“ (und in der Schublade bzw. als Lupe oben).
  await expect(bar.getByRole("link")).toHaveText(["Übersicht", "Aufgaben", "Neu", "Notizen"]);
  await bar.getByText("Mehr").tap();
  await page.getByTestId("bottom-nav-more").getByRole("link", { name: "Transfer" }).tap();
  await expect(page).toHaveURL(/\/transfer$/);
  await bar.getByText("Mehr").tap();
  await page.getByTestId("bottom-nav-more").getByRole("link", { name: "Einstellungen" }).tap();
  await expect(page).toHaveURL(/\/einstellungen/);

  // Eingaben ≥ 16 px (kein Zoom auf iOS)
  await page.goto("/");
  const size = await page.locator("#quick-note-content").evaluate((el) => parseFloat(getComputedStyle(el).fontSize));
  expect(size).toBeGreaterThanOrEqual(16);

  await page.goto(projectUrl);
  const topicUrl = new URL((await page.getByTestId("topic-list").getByRole("link", { name: "Unterwegs" }).getAttribute("href"))!, BASE).pathname;
  for (const url of ["/", "/projekte", projectUrl, `${topicUrl}/dateien`, `${topicUrl}/notizen/neu`, `${topicUrl}/grafiken`, "/suche?q=test", "/transfer", "/einstellungen/api-keys", "/teilen"]) {
    await page.goto(url);
    await noHorizontalOverflow(page, url);
  }
});

test("Schnellnotiz, Transfer-Ablage und Notiz im mobilen Editor per Touch", async ({ page }) => {
  await newUser(page, "mobil-touch");
  const name = `Touch ${uid()}`;
  await createProject(page, name);

  // Schnellnotiz (auf dem Handy oberhalb von „Zuletzt geändert“); Verknüpfung fokussiert das Feld
  await page.goto("/?schnellnotiz=1");
  await expect(page.locator("#quick-note-content")).toBeFocused();
  await page.locator("#quick-note-content").fill("Vom Handy notiert");
  await page.getByRole("button", { name: "Notiz anlegen" }).tap();
  await expect(page.getByTestId("quick-note-done")).toContainText("Vom Handy notiert");

  // Transfer: Text und Foto (Kamera-Eingabe)
  await page.goto("/transfer");
  await expect(page.getByTestId("realtime-status")).toHaveAttribute("data-state", "open");
  await expect(page.getByTestId("drop-drag-handle")).toHaveCount(0);
  await page.getByTestId("transfer-text").fill("Link fürs Büro https://example.org/x");
  await page.getByRole("button", { name: "Text ablegen" }).tap();
  await expect(page.getByTestId("drop-item").filter({ hasText: "Link fürs Büro" })).toBeVisible();
  await expect(page.getByText("Foto aufnehmen")).toBeVisible();
  await page.getByTestId("transfer-camera-input").setInputFiles({ name: "foto.png", mimeType: "image/png", buffer: Buffer.from("89504e470d0a1a0a", "hex") });
  await expect(page.getByTestId("drop-item").filter({ hasText: "foto.png" })).toBeVisible();
  await noHorizontalOverflow(page, "/transfer mit Einträgen");

  // Notiz im mobilen Editor anlegen
  await page.goto("/projekte");
  await page.getByRole("link", { name }).first().tap();
  await sections(page).getByRole("link", { name: "Notizen" }).tap();
  await page.getByRole("link", { name: "+ Notiz" }).first().tap();
  await page.locator("#note-title").fill("Unterwegs geschrieben");
  const toolbar = page.getByTestId("editor-toolbar");
  // Werkzeugleiste: eine Zeile, waagerecht scrollbar statt umbrochen
  const tb = await toolbar.evaluate((el) => ({ h: el.clientHeight, sw: el.scrollWidth, cw: el.clientWidth }));
  expect(tb.h).toBeLessThan(60);
  expect(tb.sw).toBeGreaterThan(tb.cw);
  await noHorizontalOverflow(page, "Editor");
  await fillNote(page, "# Hallo vom Handy");
  await page.getByRole("button", { name: "Anlegen" }).tap();
  await expect(page.getByTestId("note-title")).toHaveText("Unterwegs geschrieben");

  // Gelesene Notiz: kein Suchfeld im Kopf, der Text beginnt in der oberen Hälfte
  // (ohne Rollen-Etikett, Anheften/Ausblenden, Stand und „Versionen“ im Kopf).
  await expect(page.getByTestId("header-search")).toBeHidden();
  await expect(page.getByTestId("project-role")).toBeHidden();
  await expect(page.getByTestId("project-hide")).toBeHidden();
  await expect(page.getByTestId("project-head-more")).toBeHidden();
  await expect(page.getByTestId("note-meta")).toBeHidden();
  await expect(page.getByRole("link", { name: "Versionen", exact: true })).toBeHidden();
  const text = (await page.getByTestId("markdown").boundingBox())!;
  expect(text.y).toBeLessThan(740 / 2);
  // Untere Leiste: Die Notiz im Projekt markiert „Notizen“, nicht „Mehr“ (Projekte).
  const bottom = page.getByTestId("bottom-nav");
  await expect(bottom.getByRole("link", { name: "Notizen" })).toHaveAttribute("aria-current", "page");
  await expect(bottom.locator("summary")).not.toHaveAttribute("aria-current", "page");
  // „Mehr“ öffnet sich im Fenster, ohne die Seite zu verbreitern; dort stehen Rolle, Stand und Versionen
  await page.getByTestId("content-more").locator("summary").tap();
  const details = page.getByTestId("content-more-details");
  await expect(details).toContainText("Deine Rolle: Verwalten");
  await expect(details).toContainText("Version 1");
  await expect(details.getByRole("link", { name: "Alle Versionen" })).toBeVisible();
  const panel = (await page.getByTestId("content-more").getByRole("button", { name: "Notiz löschen" }).boundingBox())!;
  expect(panel.x).toBeGreaterThanOrEqual(0);
  expect(panel.x + panel.width).toBeLessThanOrEqual(360);
  await noHorizontalOverflow(page, "Notiz mit offenem Menü „Mehr“");
  // Kurze Notiz, langes Menü: Es scrollt in sich (e2e/mehr-menue.spec.ts); am Ende
  // liegt „Notiz löschen“ über der festen unteren Leiste.
  await page.getByTestId("content-more").locator(":scope > div").evaluate((el) => el.scrollTo(0, el.scrollHeight));
  const del = (await page.getByTestId("content-more").getByRole("button", { name: "Notiz löschen" }).boundingBox())!;
  const nav = (await bottom.boundingBox())!;
  expect(del.y + del.height, "„Notiz löschen“ endet über der unteren Leiste").toBeLessThanOrEqual(nav.y);
});

test("PWA: Manifest, Service Worker, Offline-Seite, nach dem Abmelden nichts Privates im Cache", async ({ page, context }) => {
  // Manifest und Icons ohne Anmeldung (der Browser lädt sie ohne Cookies)
  const anon = await apiRequest.newContext({ baseURL: BASE });
  const res = await anon.get("/manifest.webmanifest", { maxRedirects: 0 });
  expect(res.status()).toBe(200);
  const manifest = (await res.json()) as { name: string; display: string; start_url: string; icons: Array<{ src: string; purpose?: string }>; share_target?: { action: string } };
  expect(manifest).toMatchObject({ name: "Digital Brain", display: "standalone", start_url: "/" });
  expect(manifest.icons.some((i) => i.purpose === "maskable")).toBe(true);
  for (const icon of manifest.icons) expect((await anon.get(icon.src, { maxRedirects: 0 })).status(), icon.src).toBe(200);
  expect(manifest.share_target?.action).toBe("/api/teilen");
  const sw = await anon.get("/sw.js", { maxRedirects: 0 });
  expect(sw.status()).toBe(200);
  expect(sw.headers()["cache-control"]).toContain("no-cache");
  expect((await anon.get("/offline.html", { maxRedirects: 0 })).status()).toBe(200);
  await anon.dispose();

  await newUser(page, "mobil-pwa");
  await expect(page.locator('link[rel="manifest"]')).toHaveAttribute("href", "/manifest.webmanifest");
  const scope = await page.evaluate(async () => (await navigator.serviceWorker.ready).scope);
  expect(scope).toBe(`${BASE}/`);
  await page.reload();
  await expect.poll(() => page.evaluate(() => Boolean(navigator.serviceWorker.controller))).toBe(true);
  await page.goto("/projekte");

  // Ohne Netz: Offline-Seite statt Browser-Fehler
  await context.setOffline(true);
  await page.goto("/transfer").catch(() => undefined);
  await expect(page.getByRole("heading", { name: "Keine Verbindung" })).toBeVisible();
  await context.setOffline(false);

  // Wieder online: Seiten kommen sofort wieder vom Netz (die Emulation
  // erreicht den Worker mit kurzer Verzögerung — deshalb erneut versuchen).
  await expect(async () => {
    await page.goto("/");
    await expect(page.getByTestId("bottom-nav")).toBeVisible({ timeout: 2000 });
  }).toPass({ timeout: 20_000 });

  // Abmelden: im Cache liegen nur Build-Dateien, Icons und die Offline-Seite
  await page.getByTestId("bottom-nav").getByText("Mehr").tap();
  await page.getByRole("button", { name: "Abmelden" }).tap();
  await expect(page).toHaveURL(/\/login/);
  const cached = await page.evaluate(async () => {
    const out: string[] = [];
    for (const key of await caches.keys()) for (const r of await (await caches.open(key)).keys()) out.push(new URL(r.url).pathname);
    return out;
  });
  expect(cached.length).toBeGreaterThan(0);
  for (const p of cached) expect(p, p).toMatch(/^\/(_next\/static\/|icons\/|offline\.html$)/);
});

/** Formular wie vom Betriebssystem beim Teilen. */
function shareForm(extra: Record<string, string> = {}, files: Array<{ name: string; mimeType: string; buffer: Buffer }> = []) {
  const form = new FormData();
  for (const [k, v] of Object.entries({ title: "Artikel", text: "Lesenswert", url: "https://example.org/artikel", ...extra })) form.append(k, v);
  for (const f of files) form.append("dateien", new Blob([new Uint8Array(f.buffer)], { type: f.mimeType }), f.name);
  return form;
}

test("Teilen-Ziel: ohne Sitzung nichts gespeichert, mit Sitzung erst nach Bestätigung", async ({ page }) => {
  // Ohne Sitzung: Weiterleitung zur Anmeldung, nichts abgelegt
  const anonMark = `anonym-${uid()}`;
  const anon = await apiRequest.newContext({ baseURL: BASE });
  const r0 = await anon.post("/api/teilen", { multipart: shareForm({ text: anonMark }), maxRedirects: 0 });
  expect(r0.status()).toBe(303);
  expect(r0.headers().location).toMatch(/^\/login\?callbackUrl=/);
  await anon.dispose();
  expect(sharedEntries(anonMark)).toEqual([]);

  const email = await newUser(page, "mobil-teilen");
  const name = `Teilen ${uid()}`;
  await createProject(page, name);
  await page.goto("/transfer");
  await expect(page.getByTestId("drop-empty")).toBeVisible();

  // Mit Sitzung: Zwischenablage, Bestätigungsseite, noch kein Transfer-Eintrag
  const png = Buffer.from("89504e470d0a1a0a0000000d49484452", "hex");
  const mark = `geteilt-${uid()}`;
  const r1 = await page.request.post("/api/teilen", {
    multipart: shareForm({ text: `Lesenswert ${mark}` }, [{ name: "bild.png", mimeType: "image/png", buffer: png }]),
    maxRedirects: 0,
  });
  expect(r1.status()).toBe(303);
  const location = r1.headers().location;
  expect(location).toMatch(/^\/teilen\/[0-9a-f]{32}$/);
  // Gegenprobe zu „nichts abgelegt“: Was abgelegt ist, findet `sharedEntries`.
  expect(sharedEntries(mark)).toEqual([location.split("/").pop()]);
  const drops = (await (await page.request.get("/api/drops")).json()) as { drops: unknown[] };
  expect(drops.drops).toHaveLength(0);

  // Andere Sitzung desselben Nutzers sieht das Geteilte nicht
  const second = await page.context().browser()!.newContext();
  const p2 = await second.newPage();
  await devLogin(p2, email);
  await p2.goto(location);
  await expect(p2.getByTestId("share-status")).toHaveAttribute("data-status", "weg");
  await second.close();

  await page.goto(location);
  await expect(page.getByTestId("share-text")).toContainText("Artikel");
  await expect(page.getByTestId("share-text")).toContainText("https://example.org/artikel");
  await expect(page.getByTestId("share-files")).toContainText("bild.png");
  await noHorizontalOverflow(page, "Bestätigung");
  await page.getByRole("button", { name: "An Transfer schicken" }).tap();
  await expect(page).toHaveURL(/\/transfer/);
  await expect(page.getByTestId("drop-item").filter({ hasText: "Lesenswert" })).toBeVisible();
  await expect(page.getByTestId("drop-item").filter({ hasText: "bild.png" })).toBeVisible();
  // Einmal übernommen → weg
  await page.goto(location);
  await expect(page.getByTestId("share-status")).toHaveAttribute("data-status", "weg");
  expect(sharedEntries(mark)).toEqual([]);

  // Als Notiz in ein Projekt; Ziel wird gemerkt
  const r2 = await page.request.post("/api/teilen", { multipart: shareForm({ title: "", text: "Idee für später", url: "" }), maxRedirects: 0 });
  await page.goto(r2.headers().location);
  await pickPlace(page, "Ablegen in", name);
  await page.getByRole("button", { name: "Als Notiz ablegen" }).tap();
  await expect(page.getByTestId("note-title")).toHaveText("Idee für später");

  // Zu groß: abgelehnt, nichts abgelegt
  const refused = `abgelehnt-${uid()}`;
  // Zu viele Dateien: abgelehnt
  const many = Array.from({ length: 11 }, (_, i) => ({ name: `f${i}.txt`, mimeType: "text/plain", buffer: Buffer.from(refused) }));
  const r4 = await page.request.post("/api/teilen", { multipart: shareForm({ text: refused }, many), maxRedirects: 0 });
  expect(r4.headers().location).toBe("/teilen?status=zu-gross");
  // Zu groß (angegebene Länge): ebenso
  const big = Buffer.concat([Buffer.from(refused), Buffer.alloc(101 * 1024 * 1024, 1)]);
  const r3 = await page.request.post("/api/teilen", { multipart: shareForm({ text: refused }, [{ name: "riesig.bin", mimeType: "application/octet-stream", buffer: big }]), maxRedirects: 0 });
  expect(r3.status()).toBe(303);
  expect(r3.headers().location).toBe("/teilen?status=zu-gross");
  expect(sharedEntries(refused)).toEqual([]);
  await page.goto("/teilen?status=zu-gross");
  await expect(page.getByTestId("share-status")).toBeVisible();
});
