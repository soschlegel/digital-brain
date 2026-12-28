/**
 * Ruhige Startansicht (docs/komponenten/uebersicht.md#ruhige-startansicht)
 * und Schalter „Ähnliches anzeigen“: Einstellung unter Darstellung, „/“ mit
 * Eingabefeld, höchstens drei Dingen und „Mehr ansehen“, keine Zähler in der
 * Navigation, „Ganze Übersicht“, Menüpunkte „Heute“/„Übersicht“; am Handy
 * ohne waagerechten Überlauf. Eigene, frische Person — die Einstellung des
 * gemeinsamen Admins bleibt unberührt (andere Specs erwarten die volle Übersicht).
 */
import { devices, expect, test, type Page } from "@playwright/test";

import { fillNote } from "./support/editor";
import { createProject, freshUser, uid } from "./support/helpers";

const slugOf = (url: string) => new URL(url).pathname.split("/")[2];

async function setupCalm(page: Page) {
  await createProject(page, `E2E Ruhig ${uid()}`);
  const slug = slugOf(page.url());
  await page.goto(`/projekte/${slug}/notizen/neu`);
  await page.getByLabel("Titel").fill("Haushalt");
  // Vier heute fällige Aufgaben (sehr lange Zeile zum Prüfen des Umbruchs).
  await fillNote(
    page,
    [
      "- [ ] Müll rausbringen @heute",
      "- [ ] Blumen gießen @heute",
      "- [ ] Arzttermin für die Vorsorgeuntersuchung beim Hausarzt in der Nachbarstadt vereinbaren @heute",
      "- [ ] Wäsche aufhängen @heute",
    ].join("\n"),
  );
  await page.getByRole("button", { name: "Anlegen" }).click();
  await expect(page.getByTestId("note-title")).toContainText("Haushalt");

  await page.goto("/einstellungen/darstellung");
  // Auf die Antwort des Speicherns warten: Sonst kann der nächste Seitenaufruf
  // die Einstellung noch nicht kennen (der Haken sitzt sofort, gespeichert ist später).
  const saved = page.waitForResponse((r) => r.request().method() === "POST" && r.url().includes("/einstellungen/darstellung"));
  await page.getByTestId("start-view-form").getByLabel("Ruhig").check();
  await saved;
  await expect(page.getByTestId("start-view-form").getByLabel("Ruhig")).toBeChecked();
}

test("Desktop: ruhige Startansicht, keine Zähler, ganze Übersicht erreichbar, Ähnliches abschaltbar", async ({ page, browser }) => {
  const { user } = await freshUser(page, browser, "ruhig");
  // Standard bleibt die volle Übersicht.
  await expect(user.getByTestId("overview-tiles")).toBeVisible();
  await setupCalm(user);

  await user.goto("/");
  const calm = user.getByTestId("calm-overview");
  await expect(calm).toBeVisible();
  await expect(calm.getByRole("heading", { level: 1 })).toHaveText("Heute");
  await expect(user.getByTestId("overview-tiles")).toHaveCount(0);
  // Eingabefeld wie sonst (Umschalter Notiz | Aufgabe).
  await expect(calm.locator("#schnellnotiz").getByText("Aufgabe", { exact: true })).toBeVisible();
  // Höchstens drei, ruhig beschriftet, „Mehr ansehen“ ohne Zahl.
  const rows = user.getByTestId("calm-today-list").getByTestId("task-item");
  await expect(rows).toHaveCount(3);
  await expect(user.getByTestId("calm-today-list")).not.toContainText("überfällig");
  await expect(user.getByTestId("calm-today-more")).toHaveText("Mehr ansehen");
  await expect(user.getByTestId("calm-today")).not.toContainText(/\d+ (weitere|Aufgaben)/);
  // Keine Zähler in der Navigation.
  await expect(user.getByTestId("nav-count")).toHaveCount(0);
  await expect(user.getByTestId("nav-badge")).toHaveCount(0);
  // Menü: „Heute“ führt auf „/“, „Übersicht“ zur vollen Ansicht.
  const nav = user.getByRole("navigation", { name: "Hauptnavigation", exact: true });
  await expect(nav.getByRole("link", { name: "Heute" })).toHaveAttribute("href", "/");
  await expect(nav.getByRole("link", { name: "Übersicht" })).toHaveAttribute("href", "/?ansicht=alles");
  // Markiert ist der Punkt, dessen Ansicht man sieht; der Tab heißt wie die Überschrift.
  await expect(nav.locator("[aria-current=page]")).toHaveText(["Heute"]);
  await expect(user).toHaveTitle(/^Heute/);

  // Abhaken mit Rückgängig.
  await rows.first().getByRole("checkbox").check();
  await expect(user.getByText("Rückgängig")).toBeVisible();

  // Ganze Übersicht: Kacheln wieder da.
  await user.getByTestId("calm-full-overview").click();
  await expect(user).toHaveURL(/\/\?ansicht=alles$/);
  await expect(user.getByTestId("overview-tiles")).toBeVisible();
  await expect(nav.locator("[aria-current=page]")).toHaveText(["Übersicht"]);
  await expect(user).toHaveTitle(/^Übersicht/);

  // Ähnliches ausschalten und wieder an.
  await user.goto("/einstellungen/darstellung");
  const sw = user.getByTestId("switch-aehnliches");
  await expect(sw).toHaveAttribute("aria-checked", "true");
  // Der Schalter zeigt den neuen Stand sofort; erst nach der Antwort ist er gespeichert.
  const switched = user.waitForResponse((r) => r.request().method() === "POST" && r.url().includes("/einstellungen/darstellung"));
  await sw.click();
  await switched;
  await expect(sw).toHaveAttribute("aria-checked", "false");
  await user.reload();
  await expect(user.getByTestId("switch-aehnliches")).toHaveAttribute("aria-checked", "false");

  // Zurück auf „Übersicht (alles)“: alles wie vorher.
  // Wie oben: erst nach der Antwort ist die Ansicht gespeichert.
  const restored = user.waitForResponse((r) => r.request().method() === "POST" && r.url().includes("/einstellungen/darstellung"));
  await user.getByTestId("start-view-form").getByLabel("Übersicht (alles)").check();
  await restored;
  await expect(user.getByTestId("start-view-form").getByLabel("Übersicht (alles)")).toBeChecked();
  await user.goto("/");
  await expect(user.getByTestId("overview-tiles")).toBeVisible();
  await expect(user.getByTestId("calm-overview")).toHaveCount(0);
});

test.describe("Handy", () => {
  // Ohne defaultBrowserType des Geräteprofils: Das erzwänge einen neuen Worker und ist in describe nicht erlaubt.
  const pixel = devices["Pixel 7"];
  test.use({ viewport: { width: 390, height: 844 }, userAgent: pixel.userAgent, deviceScaleFactor: pixel.deviceScaleFactor, isMobile: true, hasTouch: true });

  test("ruhige Startansicht ohne waagerechten Überlauf, unten „Heute“ ohne Zähler", async ({ page, browser }) => {
    const { user } = await freshUser(page, browser, "ruhig-mobil");
    await user.setViewportSize({ width: 390, height: 844 });
    await setupCalm(user);
    await user.goto("/");
    await expect(user.getByTestId("calm-overview")).toBeVisible();
    const overflow = await user.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
    expect(overflow).toBeLessThanOrEqual(0);
    await expect(user.getByTestId("nav-badge")).toHaveCount(0);
    const bottom = user.getByRole("navigation", { name: "Hauptnavigation unten" });
    await expect(bottom.getByRole("link", { name: "Heute" })).toHaveAttribute("aria-current", "page");

    // Unter „Mehr“ zur ganzen Übersicht: Das Menü schließt sich, markiert sind „Mehr“ und darin „Übersicht“.
    const more = bottom.getByText("Mehr", { exact: true });
    const full = user.getByTestId("bottom-nav-more").getByRole("link", { name: "Übersicht" });
    await more.click();
    await expect(full).toHaveAttribute("href", "/?ansicht=alles");
    await expect(full).not.toHaveAttribute("aria-current");
    await full.click();
    await expect(user.getByTestId("overview-tiles")).toBeVisible();
    await expect(user.getByTestId("bottom-nav-more")).toBeHidden();
    await expect(bottom.locator("summary")).toHaveAttribute("aria-current", "page");
    await more.click();
    await expect(full).toHaveAttribute("aria-current", "page");
    await bottom.getByRole("link", { name: "Heute" }).click();
    await expect(user.getByTestId("calm-overview")).toBeVisible();
    await expect(bottom.getByRole("link", { name: "Heute" })).toHaveAttribute("aria-current", "page");

    // Über die Schublade ebenso: Sie schließt sich, unten ist „Heute“ nicht mehr markiert.
    await user.getByTestId("drawer-open").click();
    await user.getByTestId("drawer-nav").getByRole("link", { name: "Übersicht" }).click();
    await expect(user.getByTestId("overview-tiles")).toBeVisible();
    await expect(user.getByTestId("drawer")).not.toHaveAttribute("open");
    await expect(bottom.getByRole("link", { name: "Heute" })).not.toHaveAttribute("aria-current");
    await expect(bottom.locator("summary")).toHaveAttribute("aria-current", "page");
  });
});
