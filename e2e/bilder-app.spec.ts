/**
 * Bilder groß ansehen (components/lightbox.tsx), Links auf die eigene
 * Instanz im selben Fenster (components/pwa/same-window-links.tsx) und
 * „App installieren“ unter Einstellungen → App (docs/komponenten/mobil-pwa.md).
 */
import { request as apiRequest, expect, test } from "@playwright/test";

import { fillNote } from "./support/editor";
import { createProject, loginAsAdmin, openAccountMenu, sections, uid } from "./support/helpers";

const BASE = `http://localhost:${process.env.E2E_PORT ?? 3200}`;

test("Bild in einer Notiz: Klick öffnet Vollbild, Escape schließt, Link hat Vorrang; eigene Links bleiben im Fenster", async ({ page, context }) => {
  await loginAsAdmin(page);
  await createProject(page, `E2E Bilder ${uid()}`);
  await sections(page).getByRole("link", { name: "Notizen", exact: true }).click();
  await page.getByRole("link", { name: "Neue Notiz" }).click();
  await page.getByLabel("Titel").fill("Bilder");
  await fillNote(
    page,
    [
      "![Logo groß](/icons/icon-512.png)",
      "",
      "[![Verlinktes Bild](/icons/icon-192.png)](/hilfe)",
      "",
      `[Hilfe absolut](${BASE}/hilfe) und [Hilfe relativ](/hilfe) und [Extern](https://example.org/)`,
    ].join("\n"),
  );

  // Schon in der Vorschau des Editors.
  const preview = page.getByTestId("note-preview");
  await preview.getByRole("img", { name: "Logo groß" }).click();
  const box = page.getByTestId("lightbox");
  await expect(box).toBeVisible();
  await expect(box).toHaveAttribute("role", "dialog");
  await expect(box).toHaveAttribute("aria-modal", "true");
  await page.keyboard.press("Escape");
  await expect(box).toHaveCount(0);
  await page.getByRole("button", { name: "Anlegen" }).click();
  await expect(page.getByTestId("note-title")).toHaveText("Bilder");
  const noteUrl = page.url();

  // Gelesene Notiz: Bild mit Zoom-Zeiger, Vollbild mit Schließen-Knopf und Original.
  const md = page.getByTestId("markdown");
  const img = md.getByRole("img", { name: "Logo groß" });
  await expect(img).toHaveAttribute("data-lightbox", "");
  await expect(img).toHaveCSS("cursor", "zoom-in");
  await img.click();
  await expect(box).toBeVisible();
  await expect(page.getByTestId("lightbox-image")).toHaveAttribute("alt", "Logo groß");
  await expect(page.getByTestId("lightbox-original")).toHaveAttribute("target", "_blank");
  await expect(page.getByTestId("lightbox-close")).toBeFocused();
  // Klick daneben schließt; Fokus zurück aufs Bild.
  await box.click({ position: { x: 5, y: 200 } });
  await expect(box).toHaveCount(0);
  await expect(img).toBeFocused();
  // Tastatur: Enter öffnet, Escape schließt.
  await page.keyboard.press("Enter");
  await expect(box).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(box).toHaveCount(0);

  // Bild in einem Link: der Link gewinnt.
  const linked = md.getByRole("img", { name: "Verlinktes Bild" });
  await expect(linked).not.toHaveAttribute("data-lightbox", "");

  // Interne Links ohne target, externe mit target=_blank und noopener.
  await expect(md.getByRole("link", { name: "Hilfe relativ" })).not.toHaveAttribute("target", /.+/);
  const external = md.getByRole("link", { name: "Extern" });
  await expect(external).toHaveAttribute("target", "_blank");
  await expect(external).toHaveAttribute("rel", /noopener/);

  // Absolute Adresse der eigenen Instanz: kein neues Fenster, Navigation im selben Tab.
  let popups = 0;
  context.on("page", () => popups++);
  await md.getByRole("link", { name: "Hilfe absolut" }).click();
  await expect(page).toHaveURL(`${BASE}/hilfe`);
  expect(popups).toBe(0);

  // Verlinktes Bild: öffnet den Link, kein Vollbild.
  await page.goto(noteUrl);
  await md.getByRole("img", { name: "Verlinktes Bild" }).click();
  await expect(page).toHaveURL(`${BASE}/hilfe`);
  await expect(box).toHaveCount(0);
  expect(popups).toBe(0);
});

test("Manifest: vorhandenes App-Fenster wird wiederverwendet (launch_handler)", async () => {
  const anon = await apiRequest.newContext({ baseURL: BASE });
  const res = await anon.get("/manifest.webmanifest", { maxRedirects: 0 });
  expect(res.status()).toBe(200);
  const manifest = (await res.json()) as { launch_handler?: { client_mode: string[] }; scope: string; id: string; share_target?: { action: string } };
  expect(manifest.launch_handler).toEqual({ client_mode: ["navigate-existing", "auto"] });
  expect(manifest.scope).toBe("/");
  expect(manifest.id).toBe("/");
  expect(manifest.share_target?.action).toBe("/api/teilen");
  await anon.dispose();
});

test("Einstellungen → App: „App installieren“ mit Anleitung, erreichbar über das Konto-Menü", async ({ page }) => {
  await loginAsAdmin(page);
  await openAccountMenu(page);
  await page.getByTestId("account-menu").getByRole("link", { name: "App installieren" }).click();
  await expect(page).toHaveURL(/\/einstellungen\/app$/);
  await expect(page.getByRole("heading", { name: "App installieren" })).toBeVisible();
  const panel = page.getByTestId("install-app");
  // Headless-Chromium liefert kein beforeinstallprompt: Anleitung für den Computer.
  await expect(panel).toHaveAttribute("data-mode", "desktop");
  await expect(panel).toContainText("Adressleiste");
  await panel.getByText("Andere Geräte").click();
  await expect(panel).toContainText("Zum Home-Bildschirm");

  // Liefert der Browser das Angebot, startet der Knopf den Dialog des Browsers.
  await page.evaluate(() => {
    const e = new Event("beforeinstallprompt", { cancelable: true }) as Event & { prompt: () => Promise<void>; userChoice: Promise<{ outcome: string }> };
    e.prompt = async () => {
      (window as unknown as { __prompted: boolean }).__prompted = true;
    };
    e.userChoice = Promise.resolve({ outcome: "dismissed" });
    window.dispatchEvent(e);
  });
  await expect(panel).toHaveAttribute("data-mode", "prompt");
  await panel.getByRole("button", { name: "App installieren" }).click();
  await expect.poll(() => page.evaluate(() => (window as unknown as { __prompted?: boolean }).__prompted)).toBe(true);
  await expect(panel).toContainText("Nicht installiert");
});

test.describe("als installierte App", () => {
  test.use({ colorScheme: "light" });
  test("„Bereits installiert“ und kein Menüeintrag", async ({ page }) => {
    // display-mode: standalone lässt sich im Test nur über matchMedia nachbilden.
    await page.addInitScript(() => {
      const real = window.matchMedia.bind(window);
      window.matchMedia = (q: string) => (q.includes("display-mode: standalone") ? ({ ...real(q), matches: true, media: q, addEventListener() {}, removeEventListener() {} } as MediaQueryList) : real(q));
    });
    await loginAsAdmin(page);
    await page.goto("/einstellungen/app");
    await expect(page.getByTestId("install-app-installed")).toContainText("Bereits installiert");
    await openAccountMenu(page);
    await expect(page.getByTestId("account-menu").getByRole("link", { name: "App installieren" })).toHaveCount(0);
  });
});
