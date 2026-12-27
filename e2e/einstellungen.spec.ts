/**
 * Einstellungen neu (docs/komponenten/oberflaeche.md#einstellungen): gruppierte
 * Leiste mit Suche, Instanz nur für Admins, alte Adressen; Navigation selbst
 * bestimmen (Seitenleiste und untere Leiste); Farbschema ohne Flackern;
 * Symbol je Projekt.
 */
import { devices, expect, test } from "@playwright/test";

import { acceptDialogs, createProject, freshUser, loginAsAdmin, settingsNav, uid } from "./support/helpers";

test("Einstellungsleiste: Gruppen, Suche filtert, Instanz nur für Admins, alte Adressen", async ({ page, browser }) => {
  const { user } = await freshUser(page, browser, "einst");

  // Admin: drei Gruppen, die Instanz verlinkt die Verwaltung.
  await page.goto("/einstellungen");
  const nav = settingsNav(page);
  await expect(nav.getByRole("heading")).toHaveText(["Persönlich", "Verbindungen", "Instanz (Admin)"]);
  await expect(nav.getByRole("link", { name: "Benutzerverwaltung" })).toHaveAttribute("href", "/verwaltung/benutzer");
  await expect(nav.getByRole("link", { name: "Profil" })).toHaveAttribute("aria-current", "page");
  await expect(page.getByRole("heading", { name: "Profil", level: 1 })).toBeVisible();

  // Suche filtert nach Stichworten (ohne Neuladen).
  await nav.getByRole("searchbox", { name: "Einstellung suchen" }).fill("Passwort");
  await expect(nav.getByRole("link")).toHaveText(["Sicherheit (Zwei-Faktor)"]);
  await nav.getByRole("searchbox", { name: "Einstellung suchen" }).fill("impressum");
  await expect(nav.getByRole("link")).toHaveText(["Betreiber und Rechtliches"]);
  await nav.getByRole("searchbox", { name: "Einstellung suchen" }).fill("gibt es nicht");
  await expect(nav.getByTestId("settings-search-empty")).toBeVisible();
  await nav.getByRole("searchbox", { name: "Einstellung suchen" }).fill("");
  await nav.getByRole("link", { name: "Sicherheit (Zwei-Faktor)" }).click();
  await expect(page).toHaveURL(/\/einstellungen\/sicherheit$/);
  await expect(settingsNav(page).getByRole("link", { name: "Sicherheit (Zwei-Faktor)" })).toHaveAttribute("aria-current", "page");

  // Alte Adressen gelten weiter, die Verwaltung zeigt dieselbe Leiste.
  for (const url of ["/einstellungen/api-keys", "/einstellungen/erinnerungen", "/einstellungen/app", "/verwaltung", "/verwaltung/benutzer", "/verwaltung/ki", "/verwaltung/private-projekte"]) {
    const res = await page.goto(url);
    expect(res?.status(), url).toBe(200);
    await expect(settingsNav(page).locator("[aria-current=page]"), url).toHaveCount(1);
  }
  await expect(settingsNav(page).getByRole("link", { name: "Private Projekte" })).toHaveAttribute("aria-current", "page");
  await settingsNav(page).getByRole("link", { name: "Betreiber und Rechtliches" }).click();
  await expect(page).toHaveURL(/\/verwaltung#betreiber$/);
  await expect(page.getByTestId("operator-settings")).toBeInViewport();
  // Sprungleiste der Administration.
  await page.getByTestId("admin-toc").getByRole("link", { name: "Öffentliche Links" }).click();
  await expect(page).toHaveURL(/\/verwaltung#oeffentliche-links$/);
  await expect(page.getByTestId("public-share-settings")).toBeInViewport();

  // Normale Person: keine Instanz-Gruppe, Verwaltung nicht erreichbar.
  await user.goto("/einstellungen/api-keys");
  await expect(settingsNav(user).getByRole("heading")).toHaveText(["Persönlich", "Verbindungen"]);
  await expect(settingsNav(user).getByRole("link", { name: "Administration" })).toHaveCount(0);
  await expect(settingsNav(user).locator('a[href^="/verwaltung"]')).toHaveCount(0);
  await user.goto("/verwaltung");
  await expect(user).not.toHaveURL(/\/verwaltung/);
  await user.context().close();
});

test("Navigation-Schalter: aus → weg in Leiste und Handy-Leiste, bleibt nach Neuladen, per Adresse erreichbar; Reihenfolge und Angeheftetes", async ({ page, browser }) => {
  acceptDialogs(page);
  const { user } = await freshUser(page, browser, "navi");
  const main = user.getByRole("navigation", { name: "Hauptnavigation", exact: true });
  await expect(main.getByRole("link")).toHaveText(["Übersicht", "Heute", "Aufgaben", "Notizen", "Projekte", "Transfer", "Suche"]);

  await user.goto("/einstellungen/navigation");
  const transfer = user.getByRole("switch", { name: "Transfer" });
  await expect(transfer).toHaveAttribute("aria-checked", "true");
  await expect(user.getByRole("switch", { name: "Übersicht" })).toBeDisabled();
  // Tastatur: Fokus auf den Schalter, Leertaste schaltet.
  await transfer.focus();
  await user.keyboard.press("Space");
  await expect(transfer).toHaveAttribute("aria-checked", "false");
  await expect(main.getByRole("link", { name: "Transfer" })).toHaveCount(0);
  await user.getByRole("switch", { name: "Hilfe" }).click();
  await expect(user.getByRole("switch", { name: "Hilfe" })).toHaveAttribute("aria-checked", "true");
  await expect(main.getByRole("link")).toHaveText(["Übersicht", "Heute", "Aufgaben", "Notizen", "Projekte", "Suche", "Hilfe"]);

  // Bleibt nach Neuladen (gespeichert je Person), Seite selbst erreichbar.
  await user.reload();
  await expect(user.getByRole("switch", { name: "Transfer" })).toHaveAttribute("aria-checked", "false");
  await expect(main.getByRole("link", { name: "Transfer" })).toHaveCount(0);
  expect((await user.goto("/transfer"))?.status()).toBe(200);
  await expect(user.getByTestId("transfer-dropzone")).toBeVisible();

  // Handy: untere Leiste mit drei Punkten und „Neu“; Projekte und Hilfe unter „Mehr“, Transfer nirgends.
  await user.setViewportSize({ width: 390, height: 844 });
  await user.goto("/");
  const bar = user.getByTestId("bottom-nav");
  await expect(bar.getByRole("link")).toHaveText(["Übersicht", "Aufgaben", "Neu", "Notizen"]);
  await bar.getByText("Mehr").click();
  await expect(user.getByTestId("bottom-nav-more").getByRole("link", { name: "Hilfe" })).toHaveCount(1);
  await expect(user.getByTestId("bottom-nav-more").getByRole("link", { name: "Projekte" })).toHaveCount(1);
  await expect(user.getByTestId("bottom-nav-more").getByRole("link", { name: "Transfer" })).toHaveCount(0);
  await user.setViewportSize({ width: 1280, height: 800 });

  // Wieder einschalten.
  await user.goto("/einstellungen/navigation");
  await user.getByRole("switch", { name: "Transfer" }).click();
  await expect(main.getByRole("link", { name: "Transfer" })).toBeVisible();

  // Projekte: „zuletzt benutzt zuerst“ und Angeheftetes lösen.
  const tag = uid();
  await createProject(user, `Aaa ${tag}`);
  await createProject(user, `Zzz ${tag}`);
  const projects = user.getByTestId("sidebar").getByTestId("sidebar-projects").getByTestId("sidebar-project");
  const mine = projects.filter({ hasText: tag });
  await expect(mine).toHaveText([`Aaa ${tag}`, `Zzz ${tag}`]);
  await user.goto("/einstellungen/navigation");
  // Die Wahl speichert sich selbst (Server Action). Erst deren Antwort abwarten:
  // Ein Neuladen davor bricht die Anfrage ab, und die Wahl ist nicht gespeichert.
  const saved = user.waitForResponse((r) => r.request().method() === "POST" && new URL(r.url()).pathname === "/einstellungen/navigation");
  await user.getByRole("radio", { name: "Zuletzt benutzt zuerst" }).check();
  await expect(user.getByRole("radio", { name: "Zuletzt benutzt zuerst" })).toBeChecked();
  expect((await saved).ok()).toBe(true);
  await user.reload();
  await expect(user.getByRole("radio", { name: "Zuletzt benutzt zuerst" })).toBeChecked();
  await expect(mine).toHaveText([`Zzz ${tag}`, `Aaa ${tag}`]);

  // Anheften in der Leiste, lösen in den Einstellungen.
  // Die Nadel erscheint erst beim Überfahren (ohne Breite, damit Namen nicht gekürzt werden).
  await mine.filter({ hasText: `Aaa ${tag}` }).hover();
  await mine.filter({ hasText: `Aaa ${tag}` }).getByTestId("pin-toggle").click();
  await expect(user.getByTestId("sidebar-pinned")).toContainText(`Aaa ${tag}`);
  await user.reload();
  const pinned = user.getByTestId("nav-pinned");
  await expect(pinned).toContainText(`Aaa ${tag}`);
  await pinned.getByRole("button", { name: "Lösen" }).click();
  await expect(user.getByTestId("nav-pinned-empty")).toBeVisible();
  await expect(user.getByTestId("sidebar-pinned")).toHaveCount(0);
  await user.context().close();
});

test("Farbschema: Wahl bleibt nach Neuladen, steht schon im Server-HTML; System folgt dem Gerät", async ({ page, browser }) => {
  const { user } = await freshUser(page, browser, "design");
  await user.emulateMedia({ colorScheme: "light" });
  await user.goto("/einstellungen/darstellung");
  const html = user.locator("html");
  await expect(html).not.toHaveAttribute("data-theme", /.+/);
  await expect(user.getByRole("radio", { name: "Wie das System" })).toBeChecked();

  await user.getByRole("radio", { name: "Dunkel" }).check();
  await expect(html).toHaveAttribute("data-theme", "dunkel");
  // Gespeichert: Cookie und Datenbank; das Server-HTML trägt das Attribut schon (kein Flackern).
  await expect.poll(async () => (await user.context().cookies()).find((c) => c.name === "db_design")?.value).toBe("dunkel");
  const raw = await (await user.request.get("/einstellungen/darstellung")).text();
  expect(raw).toMatch(/<html[^>]*data-theme="dunkel"/);
  await user.reload();
  await expect(html).toHaveAttribute("data-theme", "dunkel");
  await expect(user.getByRole("radio", { name: "Dunkel" })).toBeChecked();
  const bg = await user.evaluate(() => getComputedStyle(document.body).backgroundColor);
  expect(bg).toBe("rgb(19, 20, 24)");

  // Anderes Gerät ohne Cookie: die gespeicherte Wahl wird übernommen.
  await user.context().clearCookies({ name: "db_design" });
  await user.goto("/");
  await expect(html).toHaveAttribute("data-theme", "dunkel");

  await user.goto("/einstellungen/darstellung");
  await user.getByRole("radio", { name: "Hell" }).check();
  await expect(html).toHaveAttribute("data-theme", "hell");
  await expect.poll(async () => (await user.context().cookies()).find((c) => c.name === "db_design")?.value).toBe("hell");
  await user.emulateMedia({ colorScheme: "dark" });
  await user.reload();
  // Fest „Hell“ trotz dunklem System.
  expect(await user.evaluate(() => getComputedStyle(document.body).backgroundColor)).toBe("rgb(246, 246, 248)");
  await user.getByRole("radio", { name: "Wie das System" }).check();
  await expect(html).not.toHaveAttribute("data-theme", /.+/);
  await expect.poll(() => user.evaluate(() => getComputedStyle(document.body).backgroundColor)).toBe("rgb(19, 20, 24)");
  await user.context().close();
});

test("Symbol je Projekt: Radio-Gruppe mit Namen, sichtbar in Leiste, Kopf und Liste", async ({ page }) => {
  await loginAsAdmin(page);
  const name = `Symbol ${uid()}`;
  await createProject(page, name);
  const url = page.url();
  await page.goto(`${url}/profil`);
  const field = page.getByTestId("project-icon-field");
  await expect(field.getByRole("radio", { name: "Kein Symbol" })).toBeChecked();
  await field.getByRole("radio", { name: "Garten", exact: true }).check({ force: true });
  await page.getByRole("button", { name: "Speichern" }).click();
  await expect(page).toHaveURL(`${url}/profil`);
  await expect(field.getByRole("radio", { name: "Garten", exact: true })).toBeChecked();

  // Seitenleiste, Projektkopf und Projektliste zeigen das Symbol auf der Farbkachel.
  const row = page.getByTestId("sidebar").getByTestId("sidebar-project").filter({ hasText: name });
  await expect(row.locator('[data-testid=project-color][data-icon="garten"]')).toHaveCount(1);
  await page.goto(url);
  await expect(page.locator('[data-testid=project-color][data-icon="garten"]').first()).toBeVisible();
  await page.goto("/projekte");
  await expect(page.getByTestId("project-list").locator("li").filter({ hasText: name }).locator('[data-icon="garten"]')).toHaveCount(2);

  // Zurück auf „Kein Symbol“: wieder der Anfangsbuchstabe.
  await page.goto(`${url}/profil`);
  await page.getByTestId("project-icon-field").getByRole("radio", { name: "Kein Symbol" }).check({ force: true });
  await page.getByRole("button", { name: "Speichern" }).click();
  await expect(page.getByTestId("project-icon-field").getByRole("radio", { name: "Kein Symbol" })).toBeChecked();
  await expect(page.getByTestId("sidebar").getByTestId("sidebar-project").filter({ hasText: name }).locator("[data-icon]")).toHaveCount(0);
});

test.describe("Handy", () => {
  const pixel = devices["Pixel 7"];
  test.use({ viewport: { width: 390, height: 844 }, userAgent: pixel.userAgent, deviceScaleFactor: 2, isMobile: true, hasTouch: true });

  test("Einstellungen: erst die Liste, dann die Seite mit Zurück", async ({ page }) => {
    await loginAsAdmin(page);
    await page.goto("/einstellungen");
    const list = page.getByTestId("settings-mobile-list");
    await expect(list).toBeVisible();
    await expect(page.getByRole("heading", { name: "Profil", level: 1 })).toBeHidden();
    await expect(settingsNav(page).getByRole("heading")).toHaveText(["Persönlich", "Verbindungen", "Instanz (Admin)"]);
    await settingsNav(page).getByRole("searchbox", { name: "Einstellung suchen" }).fill("schlüssel");
    await settingsNav(page).getByRole("link", { name: "API-Keys" }).tap();
    await expect(page).toHaveURL(/\/einstellungen\/api-keys$/);
    await expect(page.getByTestId("settings-mobile-list")).toHaveCount(0);
    await expect(page.getByRole("heading", { name: "API-Keys", level: 1 })).toBeVisible();
    await page.getByTestId("settings-back").tap();
    await expect(page).toHaveURL(/\/einstellungen$/);
    await expect(page.getByTestId("settings-mobile-list")).toBeVisible();
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
    expect(overflow).toBeLessThanOrEqual(0);
  });
});
