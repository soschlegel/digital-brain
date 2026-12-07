/**
 * Notizen in drei Spalten (`/notizen`, docs/komponenten/notizen.md) und die
 * Projektseite mit Abschnittsleiste (docs/komponenten/projekte-topics.md):
 * Baum mit Zählern nur aus Lesbarem, Ort → Liste → Notiz über die Adresse
 * (Neuladen, Zurück), Sortierung, Handy-Ebenen, Rechte auch per direkter
 * Adresse; Einstellungen auf Unterseiten, alte Adressen, Leser ohne
 * Verwaltungsrecht.
 */
import { devices, expect, test, type Page } from "@playwright/test";

import { fillNote } from "./support/editor";
import { acceptDialogs, createProject, createTopic, inviteUser, loggedInPage, loginAsAdmin, sections, uid } from "./support/helpers";

/** Notiz über „Neue Notiz“ eines Orts anlegen. */
async function createNoteAt(page: Page, placeUrl: string, title: string, content: string) {
  await page.goto(`${placeUrl}/notizen/neu`);
  await page.getByLabel("Titel").fill(title);
  await fillNote(page, content);
  await page.getByRole("button", { name: "Anlegen" }).click();
  await expect(page.getByTestId("note-title")).toHaveText(title);
}

async function addMember(page: Page, membersUrl: string, email: string, role: string) {
  await page.goto(membersUrl);
  await page.getByLabel("Nutzer").selectOption({ label: email });
  await page.getByLabel("Rolle", { exact: true }).selectOption(role);
  await page.getByRole("button", { name: "Hinzufügen" }).click();
  await expect(page.getByTestId(`member-${email}`)).toBeVisible();
}

function treePlace(page: Page, ort: string) {
  return page.getByTestId("note-tree").locator(`[data-testid=tree-place][data-ort="${ort}"]`);
}

/** Projekt im Baum aufklappen (bei vielen Projekten — wie im E2E-Lauf — sind nur die gewählten offen). */
async function openTreeProject(page: Page, slug: string) {
  const details = page.getByTestId("note-tree").locator(`[data-slug="${slug}"] details`);
  if ((await details.getAttribute("open")) === null) await details.locator("summary").click();
  await expect(details).toHaveAttribute("open", "");
}

test("Notizen: Baum mit Zählern, Ort → Liste → Notiz, Adresse, Sortierung; zweiter Nutzer sieht nur Lesbares", async ({ page, browser }) => {
  acceptDialogs(page);
  const email = `notizleser-${uid()}@example.test`;
  const project = `E2E Ansicht ${uid()}`;
  await loginAsAdmin(page);
  await inviteUser(page, email);
  await createProject(page, project);
  const projectUrl = page.url();
  const slug = projectUrl.split("/projekte/")[1];
  await createTopic(page, "Heizung");
  await createTopic(page, "Geheim");
  await createNoteAt(page, `${projectUrl}/topics/heizung`, "Wartung Therme", "Die Therme wird **einmal im Jahr** gewartet.\n\n- [ ] Termin machen\n- [ ] Filter tauschen\n");
  await createNoteAt(page, `${projectUrl}/topics/heizung`, "Anlagendruck", "Kalt 1,5 bis 2,0 bar.");
  await createNoteAt(page, `${projectUrl}/topics/geheim`, "Geheime Notiz", "Nur für Verwalter.");
  await createNoteAt(page, projectUrl, "Hausordnung", "Mülltonnen am Dienstag.");

  // Leser: Projekt lesend, Topic „Geheim“ gesperrt.
  await addMember(page, `${projectUrl}/mitglieder`, email, "VIEWER");
  await addMember(page, `${projectUrl}/topics/geheim/mitglieder`, email, "NONE");

  // Seitenleiste → Notizen; Baum mit Zählern.
  await page.getByRole("navigation", { name: "Hauptnavigation" }).getByRole("link", { name: "Notizen" }).click();
  await expect(page).toHaveURL(/\/notizen$/);
  await expect(page.getByRole("heading", { name: "Notizen", level: 1 })).toBeVisible();
  await expect(treePlace(page, slug).getByTestId("tree-count")).toContainText("1");
  await expect(treePlace(page, `${slug}/heizung`).getByTestId("tree-count")).toContainText("2");
  await expect(treePlace(page, `${slug}/geheim`).getByTestId("tree-count")).toContainText("1");
  // Ohne Ort: zuletzt geänderte Notizen aller Orte (andere Specs schreiben parallel — nicht auf die erste Stelle prüfen).
  await expect(page.getByTestId("note-browser-item").filter({ hasText: "Hausordnung" })).toContainText(project);

  // Ort wählen → Liste; Notiz wählen → dritte Spalte. Die Adresse trägt den Zustand.
  await openTreeProject(page, slug);
  await treePlace(page, `${slug}/heizung`).click();
  await expect(page).toHaveURL(new RegExp(`/notizen\\?ort=${slug}/heizung$`));
  await expect(page.getByTestId("notes-list-total")).toContainText("2 Notizen");
  const items = page.getByTestId("note-browser-item");
  await expect(items).toHaveCount(2);
  await expect(items.first()).toContainText("Anlagendruck");
  const therme = items.filter({ hasText: "Wartung Therme" });
  await expect(therme).toContainText("Die Therme wird einmal im Jahr gewartet.");
  await expect(therme).toContainText("2 Aufgaben");
  await therme.click();
  await expect(page).toHaveURL(/notiz=/);
  await expect(page.getByTestId("note-title")).toHaveText("Wartung Therme");
  await expect(therme).toHaveAttribute("aria-current", "page");
  // Dieselben Bausteine wie die Notizseite: Bearbeiten führt in den vorhandenen Editor.
  await expect(page.getByRole("link", { name: "Bearbeiten", exact: true })).toHaveAttribute("href", /\/topics\/heizung\/notizen\/[^/]+\/bearbeiten$/);
  const noteUrl = page.url();

  // Neuladen: alles wieder da.
  await page.reload();
  await expect(page.getByTestId("note-title")).toHaveText("Wartung Therme");
  await expect(treePlace(page, `${slug}/heizung`)).toHaveAttribute("aria-current", "page");

  // Sortierung nach Titel (in der Adresse), Zurück stellt die vorige her.
  await page.getByRole("navigation", { name: "Sortierung" }).getByRole("link", { name: "Titel" }).click();
  await expect(page).toHaveURL(/sort=titel/);
  await expect(items.first()).toContainText("Anlagendruck");
  await expect(items.nth(1)).toContainText("Wartung Therme");
  await page.goBack();
  await expect(page).toHaveURL(noteUrl);
  await expect(page.getByTestId("note-title")).toHaveText("Wartung Therme");

  // Zweiter Nutzer: gesperrtes Topic fehlt im Baum, auch per Adresse nicht erreichbar.
  const user = await loggedInPage(browser, email);
  await user.goto("/notizen");
  await openTreeProject(user, slug);
  await expect(treePlace(user, `${slug}/heizung`)).toBeVisible();
  await expect(treePlace(user, `${slug}/geheim`)).toHaveCount(0);
  await expect(user.getByTestId("note-tree").locator(`[data-slug="${slug}"] summary`)).toContainText("3");
  await expect(user.getByText("Geheime Notiz")).toHaveCount(0);
  // Lesend: kein „+ Notiz“, kein „+ Topic“.
  await user.goto(`/notizen?ort=${slug}/heizung`);
  await expect(user.getByTestId("note-browser-item")).toHaveCount(2);
  await expect(user.getByTestId("notes-list-new")).toHaveCount(0);
  await expect(user.getByTestId("tree-new-topic")).toHaveCount(0);
  await user.goto(`/notizen?ort=${slug}/geheim`);
  await expect(user.getByRole("heading", { name: "Nicht gefunden" })).toBeVisible();
  const secretId = await (async () => {
    await page.goto(`/notizen?ort=${slug}/geheim`);
    return page.getByTestId("note-browser-item").first().getAttribute("data-note-id");
  })();
  await user.goto(`/notizen?notiz=${secretId}`);
  await expect(user.getByRole("heading", { name: "Nicht gefunden" })).toBeVisible();
  await user.goto(`/notizen?ort=${slug}/heizung&notiz=${secretId}`);
  await expect(user.getByRole("heading", { name: "Nicht gefunden" })).toBeVisible();
  await user.context().close();
});

test("Projektseite: Abschnittsleiste, Einstellungen auf Unterseiten, alte Adressen; Leser ohne Verwaltung", async ({ page, browser }) => {
  acceptDialogs(page);
  const email = `abschnittleser-${uid()}@example.test`;
  const project = `E2E Abschnitte ${uid()}`;
  await loginAsAdmin(page);
  await inviteUser(page, email);
  await createProject(page, project);
  const projectUrl = page.url();
  await createTopic(page, "Ablage");
  await createNoteAt(page, projectUrl, "Mit Aufgabe", "- [ ] offen\n- [x] erledigt\n");

  // Abschnittsleiste in zwei Gruppen; Zähler an Notizen und Aufgaben.
  await page.goto(projectUrl);
  const nav = sections(page);
  await expect(nav.getByRole("heading")).toHaveText(["Inhalt", "Einstellungen"]);
  await expect(nav.getByRole("link")).toHaveText(["Übersicht", "Notizen1", "Aufgaben1", "Links", "Dateien", "Grafiken", "Repos", "Profil", "Mitglieder", "KI-Auswertung", "Export und Sicherung"]);
  await expect(nav.getByRole("link", { name: "Notizen" })).toHaveAccessibleDescription("1 Notiz");
  // Übersicht zeigt nur Inhalt.
  await expect(page.getByTestId("place-recent")).toContainText("Mit Aufgabe");
  await expect(page.getByTestId("place-tasks")).toContainText("offen");
  await expect(page.locator("#edit-project-name")).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Projekt löschen" })).toHaveCount(0);

  // Einstellungen auf Unterseiten.
  await nav.getByRole("link", { name: "Profil" }).click();
  await expect(page).toHaveURL(`${projectUrl}/profil`);
  await expect(nav.getByRole("link", { name: "Profil" })).toHaveAttribute("aria-current", "page");
  await page.locator("#edit-project-description").fill("Neu beschrieben");
  await page.getByRole("button", { name: "Speichern" }).click();
  await expect(page).toHaveURL(`${projectUrl}/profil`);
  await expect(page.locator("#edit-project-description")).toHaveValue("Neu beschrieben");
  await expect(page.getByTestId("project-privacy")).toBeVisible();
  await expect(page.getByRole("button", { name: "Projekt löschen" })).toBeVisible();
  await nav.getByRole("link", { name: "Export und Sicherung" }).click();
  await expect(page.getByTestId("export-summary-button")).toBeVisible();
  await expect(page.getByTestId("github-backup")).toBeVisible();
  await nav.getByRole("link", { name: "KI-Auswertung" }).click();
  await expect(page.getByRole("heading", { name: "KI-Auswertung" })).toBeVisible();
  await page.goto(`${projectUrl}/topics/ablage`);
  await expect(sections(page).getByRole("link")).toHaveText(["Übersicht", "Notizen", "Aufgaben", "Links", "Dateien", "Grafiken", "Repos", "Profil", "Mitglieder", "KI-Auswertung", "Export und Sicherung"]);
  await sections(page).getByRole("link", { name: "Profil" }).click();
  await expect(page.locator("#edit-topic-name")).toBeVisible();

  // Alte Adressen der Reiter gelten weiter.
  for (const tab of ["notizen", "aufgaben", "links", "dateien", "grafiken", "repos", "mitglieder"]) {
    const res = await page.goto(`${projectUrl}/${tab}`);
    expect(res?.status(), tab).toBe(200);
  }

  // Leser: nur „Export und Sicherung“ unter Einstellungen; Verwaltungsseiten 404.
  await addMember(page, `${projectUrl}/mitglieder`, email, "VIEWER");
  const user = await loggedInPage(browser, email);
  await user.goto(projectUrl);
  await expect(sections(user).getByTestId("place-settings-group").getByRole("link")).toHaveText(["Export und Sicherung"]);
  for (const sub of ["profil", "ki", "mitglieder", "topics/ablage/profil"]) {
    await user.goto(`${projectUrl}/${sub}`);
    await expect(user.getByRole("heading", { name: "Nicht gefunden" }), sub).toBeVisible();
  }
  await user.goto(`${projectUrl}/sicherung`);
  await expect(user.getByTestId("export-summary-button")).toBeVisible();
  await user.context().close();
});

test("Baum: nur das gewählte Projekt offen, „Direkt am Projekt“ nur mit Notizen, „+ Topic“ nur dort; Öffnen eines Orts zählt als Besuch", async ({ page, browser }) => {
  acceptDialogs(page);
  const email = `baumleser-${uid()}@example.test`;
  const a = `E2E Baum A ${uid()}`;
  const b = `E2E Baum B ${uid()}`;
  await loginAsAdmin(page);
  await inviteUser(page, email);
  await createProject(page, b);
  const slugB = page.url().split("/projekte/")[1];
  await createProject(page, a);
  const urlA = page.url();
  const slugA = urlA.split("/projekte/")[1];
  await createTopic(page, "Eins");
  await addMember(page, `${urlA}/mitglieder`, email, "VIEWER");
  const user = await loggedInPage(browser, email);
  await createNoteAt(page, `${urlA}/topics/eins`, "Neu von Anna", "Etwas Neues.");

  // Ohne Ort: alles zu. Mit Ort: nur dieses Projekt offen.
  await page.goto("/notizen");
  const details = (slug: string) => page.getByTestId("note-tree").locator(`[data-slug="${slug}"] details`);
  await expect(details(slugA)).not.toHaveAttribute("open", "");
  await page.goto(`/notizen?ort=${slugA}/eins`);
  await expect(details(slugA)).toHaveAttribute("open", "");
  await expect(details(slugB)).not.toHaveAttribute("open", "");
  // „Direkt am Projekt“ fehlt (dort liegt nichts), „+ Topic“ nur am gewählten Projekt.
  await expect(treePlace(page, slugA)).toHaveCount(0);
  await expect(page.getByTestId("tree-new-topic")).toHaveCount(1);
  await expect(details(slugA).getByTestId("tree-new-topic")).toBeVisible();
  // Projekt ohne Topics: „Direkt am Projekt“ bleibt (sonst gäbe es dort keinen Ort).
  await details(slugB).locator("summary").click();
  await expect(treePlace(page, slugB)).toBeVisible();
  // Wer dort steht, sieht den Eintrag auch ohne Notizen.
  await page.goto(`/notizen?ort=${slugA}`);
  await expect(treePlace(page, slugA)).toHaveAttribute("aria-current", "page");

  // Zweite Person: Punkt „Neues“ am Projekt; Öffnen in /notizen nimmt ihn weg — auch nach Neuladen.
  await user.goto("/");
  const row = user.getByTestId("sidebar").getByTestId("sidebar-projects").getByTestId("sidebar-project").filter({ hasText: a });
  await expect(row.getByTestId("new-dot").first()).toBeVisible();
  await user.goto(`/notizen?ort=${slugA}/eins`);
  await expect(row.getByTestId("new-dot")).toHaveCount(0);
  await expect.poll(async () => {
    await user.reload();
    return row.getByTestId("new-dot").count();
  }).toBe(0);
  await user.context().close();
});

test.describe("Handy", () => {
  const pixel = devices["Pixel 7"];
  test.use({ viewport: { width: 390, height: 844 }, userAgent: pixel.userAgent, deviceScaleFactor: 2, isMobile: true, hasTouch: true });

  test("Notizen: eine Ebene nach der anderen mit Zurück; Projektseite als Reiterzeile mit „Einstellungen“", async ({ page }) => {
    const project = `E2E Mobil Ansicht ${uid()}`;
    await loginAsAdmin(page);
    await createProject(page, project);
    const projectUrl = page.url();
    const slug = projectUrl.split("/projekte/")[1];
    await createTopic(page, "Garten");
    await createNoteAt(page, `${projectUrl}/topics/garten`, "Bewässerung", "Hochbeet morgens.");

    // Untere Leiste → Notizen: nur der Baum.
    await page.getByTestId("bottom-nav").getByRole("link", { name: "Notizen" }).tap();
    await expect(page).toHaveURL(/\/notizen$/);
    await expect(page.getByTestId("notes-column-tree")).toBeVisible();
    await expect(page.getByTestId("notes-column-list")).toBeHidden();
    await expect(page.getByTestId("notes-back")).toBeHidden();

    // Ort → nur die Liste, Zurück-Knopf oben.
    await openTreeProject(page, slug);
    await treePlace(page, `${slug}/garten`).tap();
    await expect(page.getByTestId("notes-column-tree")).toBeHidden();
    await expect(page.getByTestId("notes-column-list")).toBeVisible();
    await expect(page.getByRole("heading", { name: "Garten", level: 1 })).toBeVisible();

    // Notiz → nur die Notiz; Zurück führt zur Liste, dann zum Baum.
    await page.getByTestId("note-browser-item").filter({ hasText: "Bewässerung" }).tap();
    await expect(page.getByTestId("note-title")).toHaveText("Bewässerung");
    await expect(page.getByTestId("notes-column-list")).toBeHidden();
    await expect(page.getByTestId("notes-back")).toHaveText("← Garten");
    await page.getByTestId("notes-back").tap();
    await expect(page.getByTestId("notes-column-list")).toBeVisible();
    await expect(page.getByTestId("note-title")).toHaveCount(0);
    await page.getByTestId("notes-back").tap();
    await expect(page.getByTestId("notes-column-tree")).toBeVisible();
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
    expect(overflow).toBeLessThanOrEqual(0);

    // Projektseite: wischbare Zeile, Einstellungen gebündelt, darunter deren Unterseiten.
    await page.goto(projectUrl);
    const row = sections(page);
    await expect(row.getByRole("link", { name: "Profil" })).toHaveCount(0);
    await row.getByRole("link", { name: "Einstellungen" }).tap();
    await expect(page).toHaveURL(`${projectUrl}/profil`);
    await page.getByRole("navigation", { name: "Einstellungen" }).getByRole("link", { name: "Export und Sicherung" }).tap();
    await expect(page).toHaveURL(`${projectUrl}/sicherung`);
    await expect(row.getByRole("link", { name: "Einstellungen" })).toHaveAttribute("aria-current", "page");
  });
});
