/**
 * Öffentliche Teilen-Links (docs/komponenten/teilen-links.md). Instanzweiter
 * Schalter → @pflicht (läuft allein am Ende):
 * Admin schaltet ein → Notiz mit Bild, internem Verweis und Mermaid teilen
 * (7 Tage, Passwort) → in frischem, NICHT angemeldetem Kontext: Kopfzeilen
 * (noindex, kein Referrer, no-store, CSP), Passwortseite, Inhalt, Bild lädt,
 * interner Verweis ist kein Link, kein App-Rahmen → Freigaben (Hauptmenü,
 * alte Adresse leitet um): Adresse und QR-Code mit genau dieser Adresse →
 * Widerrufen → dieselbe 404 wie ein unbekannter Link; gespeicherten Link
 * ohne Passwort teilen; Schalter aus → 404, Menüpunkt weg. CSP-Verstöße
 * wertet scripts/e2e.mjs aus.
 */
import { expect, test, type APIResponse, type Locator, type Page } from "@playwright/test";

import { acceptDialogs, createProject, expand, loginAsAdmin, openMoreMenu, uid } from "./support/helpers";

// 1×1-PNG (rot).
const PNG = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8DwHwAFBQIAX8jx0gAAAABJRU5ErkJggg==", "base64");

async function setSharing(page: Page, on: boolean) {
  await page.goto("/verwaltung");
  const box = page.getByTestId("public-share-settings");
  const status = box.getByTestId("public-share-settings-status");
  if (on && (await status.textContent())?.includes("Ausgeschaltet")) await box.getByRole("button", { name: "Einschalten" }).click();
  if (!on && (await status.textContent())?.includes("Eingeschaltet")) await box.getByRole("button", { name: "Ausschalten" }).click();
  await expect(status).toContainText(on ? "Eingeschaltet" : "Ausgeschaltet");
}

/** Öffnet „Öffentlich teilen …“ über das Menü „Mehr“ und legt einen Link an; liefert die Adresse. */
async function createShare(page: Page, password?: string): Promise<string> {
  await openMoreMenu(page);
  await page.getByTestId("public-share-open").click();
  await expect(page.getByRole("heading", { name: "Öffentlich teilen" })).toBeVisible();
  await expect(page.getByTestId("share-warning")).toContainText("Jeder mit dem Link kann den aktuellen Inhalt lesen");
  await expect(page.locator("#share-validity")).toHaveValue("7");
  if (password) await page.locator("#share-password-new").fill(password);
  // Mitschreiben, ob die Liste „Aktive Links“ die neue Adresse je zeigt — auch nur für einen Augenblick.
  await page.evaluate(() => {
    const w = window as unknown as { __listShowedUrl?: boolean };
    w.__listShowedUrl = false;
    new MutationObserver(() => {
      if (document.querySelector("[data-testid=share-list] [data-testid=share-url]")) w.__listShowedUrl = true;
    }).observe(document.body, { childList: true, subtree: true });
  });
  const listedBefore = await page.locator("[data-testid=share-list] [data-testid=share-url]").count();
  await page.getByRole("button", { name: "Link anlegen" }).click();
  const created = page.getByTestId("share-created");
  const url = (await created.getByTestId("share-url").textContent()) ?? "";
  expect(url).toMatch(/\/s\/[A-Za-z0-9_-]{43}$/);
  await expect(created).not.toContainText("nur jetzt");
  await expectQr(created, url);
  // Die Adresse steht nur einmal: Die Liste „Aktive Links“ verweist bei diesem Link nach oben.
  await expect(page.getByTestId("share-url")).toHaveCount(1);
  await expect(page.getByTestId("share-address-above")).toHaveCount(1);
  if (listedBefore === 0) expect(await page.evaluate(() => (window as unknown as { __listShowedUrl?: boolean }).__listShowedUrl)).toBe(false);
  // Formular danach eingeklappt; „Weiteren Link anlegen“ öffnet es frisch: Vorgabe wieder 7 Tage, Passwort leer.
  await expect(page.getByTestId("share-create-form")).toBeHidden();
  await page.getByTestId("share-create-another").click();
  await expect(page.getByTestId("share-create-form")).toBeVisible();
  await expect(page.locator("#share-validity")).toHaveValue("7");
  await expect(page.locator("#share-password-new")).toHaveValue("");
  return url;
}

/** QR-Code aufklappen: lokal erzeugtes Bild der genau gleichen Adresse, PNG und SVG zum Herunterladen. */
async function expectQr(scope: Locator, url: string) {
  const toggle = scope.getByTestId("share-qr-toggle");
  await expect(toggle).toHaveAttribute("aria-expanded", "false");
  await toggle.click();
  await expect(toggle).toHaveAttribute("aria-expanded", "true");
  const img = scope.getByTestId("share-qr-image");
  await expect(img).toBeVisible();
  await expect(img).toHaveAttribute("data-url", url);
  await expect(img).toHaveAttribute("src", /^data:image\/svg\+xml/);
  await expect(scope.getByTestId("share-qr-png")).toHaveAttribute("href", /^data:image\/png;base64,/);
  await expect(scope.getByTestId("share-qr-png")).toHaveAttribute("download", /\.png$/);
  await expect(scope.getByTestId("share-qr-svg")).toHaveAttribute("download", /\.svg$/);
}

function expectPublicHeaders(res: APIResponse) {
  const h = res.headers();
  expect(h["x-robots-tag"]).toBe("noindex, nofollow");
  expect(h["referrer-policy"]).toBe("no-referrer");
  expect(h["cache-control"]).toContain("no-store");
  expect(h["content-security-policy"]).toContain("script-src 'self' 'nonce-");
}

test("Öffentliche Teilen-Links: teilen, öffnen ohne Anmeldung, widerrufen, Schalter @pflicht", async ({ page, browser }) => {
  test.setTimeout(240_000);
  acceptDialogs(page);
  await loginAsAdmin(page);

  // Standard: aus — kein Menüpunkt „Freigaben“, keine Seite, auch die alte Adresse nicht.
  await page.goto("/verwaltung");
  await expect(page.getByTestId("public-share-settings-status")).toContainText("Ausgeschaltet");
  const mainNav = page.getByRole("navigation", { name: "Hauptnavigation", exact: true });
  await expect(mainNav.getByRole("link", { name: "Freigaben" })).toHaveCount(0);
  await expect((await page.request.get("/freigaben")).status()).toBe(404);
  await expect((await page.request.get("/einstellungen/geteilte-links", { maxRedirects: 0 })).status()).toBe(404);

  try {
    await setSharing(page, true);
    await expect(mainNav.getByRole("link", { name: "Freigaben" })).toHaveAttribute("href", "/freigaben");
    await page.goto("/datenschutz");
    await expect(page.locator("main")).toContainText("Öffentliche Teilen-Links");

    const name = `E2E Teilen ${uid()}`;
    await createProject(page, name);
    const projectUrl = page.url();
    const projectId = (await page.getByTestId("project-title").getAttribute("data-project-id"))!;
    const origin = new URL(projectUrl).origin;

    const up = await page.request.put(`/api/files?projectId=${projectId}&folder=Notizen-Anh%C3%A4nge&name=bild.png`, {
      data: PNG,
      headers: { Origin: origin, "Content-Type": "image/png" },
    });
    expect(up.status()).toBe(201);
    const fileId = (await up.json()).id as string;
    const target = await page.request.post("/api/notizen", { data: { projectId, title: "Ziel-Notiz", content: "geheim" }, headers: { Origin: origin } });
    const targetId = (await target.json()).id as string;
    const content = [
      "# Öffentliche Überschrift",
      `Siehe [Verweis auf das Ziel](/verweis/notiz/${targetId}).`,
      `![Ein Bild](/api/files/${fileId}/content)`,
      "[Extern](https://example.org/)",
      "```mermaid\nflowchart LR\n  A --> B\n```",
    ].join("\n\n");
    const created = await page.request.post("/api/notizen", { data: { projectId, title: "Geteilte Notiz", content }, headers: { Origin: origin } });
    const noteId = (await created.json()).id as string;
    const noteUrl = `${projectUrl}/notizen/${noteId}`;
    await page.goto(noteUrl);

    const shareUrl = await createShare(page, "sehr-geheim-1");
    const token = shareUrl.split("/s/")[1];
    const path = `/s/${token}`;

    // Etikett am Inhalt.
    await page.goto(noteUrl);
    await expect(page.getByTestId("public-share-badge")).toContainText("Öffentlich geteilt · bis");

    // Frischer Kontext ohne Anmeldung.
    const anon = await browser.newContext();
    const visitor = await anon.newPage();
    const unknown = await anon.request.get(`/s/${"x".repeat(43)}`);
    expect(unknown.status()).toBe(404);
    expectPublicHeaders(unknown);
    const unknownText = await visitor.goto(`/s/${"x".repeat(43)}`).then(() => visitor.locator("main").textContent());

    const first = await anon.request.get(path, { maxRedirects: 0 });
    expect(first.status()).toBe(200);
    expectPublicHeaders(first);
    // Dateien liefern ohne Passwort nichts, und der Proxy leitet nicht zur Anmeldung.
    const lockedFile = await anon.request.get(`${path}/datei/${fileId}`, { maxRedirects: 0 });
    expect(lockedFile.status()).toBe(404);

    await visitor.goto(path);
    await expect(visitor.getByRole("heading", { name: "Passwort nötig" })).toBeVisible();
    await visitor.locator("#share-password").fill("falsch-falsch");
    await visitor.getByRole("button", { name: "Öffnen" }).click();
    await expect(visitor.getByTestId("share-password-error")).toHaveText("Das Passwort stimmt nicht.");
    await visitor.locator("#share-password").fill("sehr-geheim-1");
    await visitor.getByRole("button", { name: "Öffnen" }).click();
    await expect(visitor.getByTestId("public-share-title")).toHaveText("Geteilte Notiz");
    const main = visitor.getByTestId("public-share-content");
    await expect(main.getByRole("heading", { name: "Öffentliche Überschrift" })).toBeVisible();
    // Interner Verweis: nur Text, keine Adresse.
    await expect(main.getByText("Verweis auf das Ziel")).toBeVisible();
    await expect(main.getByRole("link", { name: "Verweis auf das Ziel" })).toHaveCount(0);
    const html = await visitor.content();
    for (const bad of ["/verweis/", "/projekte/", "/api/files", targetId, projectId, name]) expect(html).not.toContain(bad);
    // Bild lädt über die öffentliche Dateiroute.
    const img = main.locator("img[alt='Ein Bild']");
    await expect(img).toHaveAttribute("src", `${path}/datei/${fileId}`);
    await expect.poll(() => img.evaluate((el) => (el as HTMLImageElement).naturalWidth)).toBe(1);
    // Mermaid ohne Lockerung der CSP.
    await expect(main.locator("img[src^='data:image/svg+xml']")).toBeVisible({ timeout: 20_000 });
    // Externer Link ohne Referrer.
    await expect(main.getByRole("link", { name: "Extern" })).toHaveAttribute("rel", "noopener noreferrer nofollow");
    // Kein App-Rahmen, schlichte Fußzeile mit Datenschutz.
    await expect(visitor.getByRole("navigation")).toHaveCount(0);
    await expect(visitor.getByTestId("public-share-footer")).toContainText("Geteilt über Digital Brain");
    await expect(visitor.getByTestId("public-share-footer").getByRole("link", { name: "Datenschutzerklärung" })).toHaveAttribute("href", "/datenschutz");
    await expect(visitor.locator('meta[name="robots"]')).toHaveAttribute("content", /noindex/);
    await expect(visitor.locator('meta[name="referrer"]')).toHaveAttribute("content", "no-referrer");
    // Datei-Antwort: Bild inline mit Sandbox, nosniff, kein Referrer.
    const fileRes = await anon.request.get(`${path}/datei/${fileId}`);
    expect(fileRes.status()).toBe(200);
    expect(fileRes.headers()["content-type"]).toBe("image/png");
    expect(fileRes.headers()["x-content-type-options"]).toBe("nosniff");
    expect(fileRes.headers()["content-security-policy"]).toContain("sandbox");
    expect(fileRes.headers()["referrer-policy"]).toBe("no-referrer");
    // Fremde Datei-Id: 404.
    expect((await anon.request.get(`${path}/datei/gibtesnicht`)).status()).toBe(404);

    // Freigaben (alte Adresse leitet um): Adresse wieder sichtbar, QR-Code, Abruf gezählt, widerrufen.
    await page.goto("/einstellungen/geteilte-links");
    await expect(page).toHaveURL(/\/freigaben$/);
    await expect(page.getByRole("heading", { name: "Freigaben", level: 1 })).toBeVisible();
    const item = page.getByTestId("share-item").filter({ hasText: "Geteilte Notiz" });
    await expect(item.getByTestId("share-item-meta")).toContainText("mit Passwort");
    await expect(item.getByTestId("share-item-meta")).toContainText("1 Abruf");
    await expect(item.getByTestId("share-url")).toHaveText(shareUrl);
    await expectQr(item, shareUrl);
    await item.getByRole("button", { name: "Widerrufen" }).click();
    await expect(page.getByTestId("share-item").filter({ hasText: "Geteilte Notiz" })).toHaveCount(0);
    const gone = await anon.request.get(path);
    expect(gone.status()).toBe(404);
    await visitor.goto(path);
    expect(await visitor.locator("main").textContent()).toBe(unknownText);

    // Gespeicherten Link ohne Passwort teilen.
    await page.goto(`${projectUrl}/links`);
    await expand(page, "new-bookmark");
    await page.locator("#bookmark-url").fill("https://example.org/geteilt");
    await page.getByRole("button", { name: "Link speichern" }).click();
    await page.getByTestId("bookmark-item").first().getByRole("link", { name: /^Details zu/ }).click();
    const linkUrl = await createShare(page);
    const linkPath = new URL(linkUrl).pathname;
    await visitor.goto(linkPath);
    await expect(visitor.getByTestId("public-share-url")).toHaveText("https://example.org/geteilt");
    await expect(visitor.getByTestId("public-share-url-open")).toHaveAttribute("rel", "noopener noreferrer nofollow");

    // Schalter aus → 404 (beim Wiedereinschalten gälte er wieder).
    await setSharing(page, false);
    expect((await anon.request.get(linkPath)).status()).toBe(404);
    await expect(mainNav.getByRole("link", { name: "Freigaben" })).toHaveCount(0);
    expect((await page.request.get("/freigaben")).status()).toBe(404);
    await setSharing(page, true);
    expect((await anon.request.get(linkPath)).status()).toBe(200);
    await anon.close();
  } finally {
    await setSharing(page, false);
  }
});
