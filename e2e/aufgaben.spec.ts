/**
 * Aufgaben aus Notizen (docs/komponenten/aufgaben.md): Notiz mit Checkboxen
 * → Reiter Aufgaben (Topic und Projekt) und Übersicht; abhaken in der Liste
 * und in der gelesenen Notiz ändert den Notiztext; Fälligkeit und
 * überfällig; @Name und „Meine“; Schnelleingabe in die Sammel-Notiz; Sprung
 * an die Zeile; zweiter Nutzer ohne Recht sieht nichts; Mobilprofil.
 */
import { devices, expect, test, type Page } from "@playwright/test";

import { berlinDay, shortDay, withDb } from "./support/db";
import { expectNoteText, fillNote, noteText, typeInNote } from "./support/editor";
import { createProject, createTopic, expand, loggedInPage, loginAsAdmin, uid } from "./support/helpers";

async function inviteNamed(page: Page, email: string, name: string) {
  await page.goto("/verwaltung/benutzer");
  await page.getByLabel("E-Mail").fill(email);
  await page.locator("#invite-name").fill(name);
  await page.getByRole("button", { name: "Einladen" }).click();
  await expect(page.getByText(`${email} eingeladen.`)).toBeVisible();
}

async function newNote(page: Page, base: string, title: string, content: string): Promise<string> {
  await page.goto(`${base}/notizen/neu`);
  await page.getByLabel("Titel").fill(title);
  await fillNote(page, content);
  await page.getByRole("button", { name: "Anlegen" }).click();
  await expect(page.getByTestId("note-title")).toHaveText(title);
  return page.url();
}

function task(page: Page, text: string) {
  return page.getByTestId("task-item").filter({ has: page.getByTestId("task-text").getByText(text, { exact: true }) });
}

test("Aufgaben: Reiter, abhaken in Liste und Notiz, Fälligkeit, @Name, Schnelleingabe, fremder Nutzer", async ({ page, browser }) => {
  test.setTimeout(180_000);
  await loginAsAdmin(page);
  const id = uid();
  const beaEmail = `bea-${id}@example.test`;
  await inviteNamed(page, beaEmail, `Bea${id} Beispiel`);
  await createProject(page, `E2E Aufgaben ${id}`);
  const projectUrl = page.url();
  await page.goto(`${projectUrl}/mitglieder`);
  await page.locator("#add-member-user").selectOption({ label: `Bea${id} Beispiel (${beaEmail})` });
  await page.locator("#add-member-role").selectOption("EDITOR");
  await page.getByRole("button", { name: "Hinzufügen" }).click();
  await expect(page.getByTestId(`member-${beaEmail}`)).toBeVisible();
  await page.goto(projectUrl);
  await createTopic(page, "Familie");
  const topicUrl = `${projectUrl}/topics/familie`;

  // Reiter-Reihenfolge im Topic
  await page.goto(topicUrl);
  await expect(page.getByRole("navigation", { name: "Bereiche" }).getByRole("link")).toHaveText(["Übersicht", "Notizen", "Aufgaben", "Links", "Dateien", "Grafiken", "Repos", "Profil", "Mitglieder", "KI-Auswertung", "Export und Sicherung"]);

  const noteUrl = await newNote(
    page,
    topicUrl,
    "Einkauf",
    `# Einkauf\n\n- [ ] Milch kaufen bis @morgen\n- [ ] Geschenk besorgen @Bea${id}\n- [x] Brot\n- [ ] Rechnung zahlen am @3.1.2099\n\n\`\`\`\n- [ ] kein Task im Code\n\`\`\``,
  );

  // Reiter Aufgaben: drei offene, im Code keine; Fälligkeit; Zuständige
  await page.getByRole("navigation", { name: "Bereiche" }).getByRole("link", { name: "Aufgaben", exact: true }).click();
  await expect(page).toHaveURL(`${topicUrl}/aufgaben`);
  await expect(page.getByTestId("task-item")).toHaveCount(3);
  await expect(page.getByText("kein Task im Code")).toHaveCount(0);
  // Die markierte Zeitangabe steht als Datum daneben, nicht noch einmal im Text („morgen“ veraltet sonst).
  await expect(task(page, "Milch kaufen").getByTestId("task-due")).toHaveText(shortDay(berlinDay(1)));
  await expect(task(page, "Rechnung zahlen").getByTestId("task-due")).toHaveText(shortDay("2099-01-03"));
  await expect(page.getByTestId("task-group-later")).toContainText("Rechnung zahlen");
  await expect(task(page, `Geschenk besorgen @Bea${id}`).getByTestId("task-assignees")).toContainText(`Bea${id} Beispiel`);
  await expect(page.getByTestId("task-group-none")).toContainText("Geschenk besorgen");

  // Überfällig: Fälligkeit in der Datenbank zurückdatieren (Zeit vergeht im Test nicht)
  await withDb((c) => c.query(`UPDATE "Task" SET "dueDate" = '2020-01-01' WHERE "text" = 'Rechnung zahlen am @3.1.2099' AND "noteId" = $1`, [noteUrl.split("/").pop()]));
  await page.reload();
  await expect(page.getByTestId("task-group-overdue")).toContainText("Rechnung zahlen");
  await expect(task(page, "Rechnung zahlen").getByTestId("task-due")).toContainText("überfällig");

  // Abhaken in der Liste → Zeile in der Notiz geändert
  await task(page, "Milch kaufen").getByTestId("task-checkbox").check();
  await expect(task(page, "Milch kaufen")).toHaveCount(0);
  await page.getByTestId("filter-status").getByRole("link", { name: "Alle", exact: true }).click();
  await expect(page).toHaveURL(`${topicUrl}/aufgaben?erledigt=1`);
  await expect(page.getByTestId("task-group-done")).toContainText("Milch kaufen");
  await expect(page.getByTestId("task-group-done")).toContainText("Brot");
  await page.getByTestId("filter-status").getByRole("link", { name: "Erledigt", exact: true }).click();
  await expect(page.getByTestId("task-item")).toHaveCount(2);
  await page.goto(`${noteUrl}/bearbeiten`);
  expect(await noteText(page)).toContain("- [x] Milch kaufen bis @morgen\n- [ ] Geschenk besorgen");

  // Abhaken in der gelesenen Notiz
  await page.goto(noteUrl);
  const boxes = page.getByTestId("markdown").getByTestId("task-checkbox");
  // Erledigte stehen eingeklappt im Archiv unter der Liste (eigener Test unten).
  const box = (text: string) => page.getByTestId("markdown").locator("li", { hasText: text }).getByTestId("task-checkbox").first();
  await expect(boxes).toHaveCount(4);
  await expect(box("Milch kaufen")).toBeChecked();
  await box("Geschenk besorgen").check();
  await expect(box("Geschenk besorgen")).toBeChecked();
  // Gespeichert, sobald die neue Version (Liste: v2, hier: v3) in der Kopfzeile steht.
  await expect(page.getByTestId("note-meta")).toContainText("Version 3");
  await page.reload();
  await expect(box("Geschenk besorgen")).toBeChecked();
  await page.getByTestId("markdown").getByTestId("task-archive-summary").click();
  await box("Geschenk besorgen").uncheck();
  await expect(page.getByTestId("note-meta")).toContainText("Version 4");
  await page.reload();
  await expect(box("Geschenk besorgen")).not.toBeChecked();

  // Sprung an die Zeile
  await page.goto(`${topicUrl}/aufgaben`);
  await task(page, `Geschenk besorgen @Bea${id}`).getByTestId("task-note-link").click();
  await expect(page).toHaveURL(/#aufgabe-z4$/);
  await expect(page.locator("#aufgabe-z4")).toBeInViewport();

  // Schnelleingabe → Sammel-Notiz „Aufgaben“
  await page.goto(`${topicUrl}/aufgaben`);
  // Es gibt schon Aufgaben: Das Formular ist eingeklappt, „+ Aufgabe“ öffnet es.
  await expect(page.getByLabel("Neue Aufgabe")).toBeHidden();
  await expand(page, "new-task");
  await page.getByLabel("Neue Aufgabe").fill("Kuchen backen bis @übermorgen");
  await page.getByRole("button", { name: "Aufgabe anlegen" }).click();
  await expect(page.getByTestId("task-saved")).toContainText("neuen Notiz „Aufgaben“");
  await expect(task(page, "Kuchen backen").getByTestId("task-due")).toHaveText(shortDay(berlinDay(2)));
  await page.getByLabel("Neue Aufgabe").fill("Tisch decken");
  await page.getByRole("button", { name: "Aufgabe anlegen" }).click();
  await expect(page.getByTestId("task-saved")).toHaveText("Aufgabe angelegt.");
  await expect(task(page, "Tisch decken")).toBeVisible();
  await page.goto(`${topicUrl}/notizen`);
  await expect(page.getByTestId("note-list").getByRole("link", { name: "Aufgaben", exact: true })).toHaveCount(1);

  // Projekt-Ebene: Aufgaben der Topics mit Topic-Namen
  await page.goto(`${projectUrl}/aufgaben`);
  await expect(task(page, "Tisch decken").getByTestId("task-note-link")).toHaveText("Familie · Aufgaben");

  // Bea: „Meine“ zeigt nur ihre, die Übersicht ihre zuerst
  const bea = await loggedInPage(browser, beaEmail);
  await bea.goto(`${topicUrl}/aufgaben?wer=meine`);
  await expect(bea.getByTestId("task-item")).toHaveCount(1);
  await expect(bea.getByTestId("task-item")).toContainText("Geschenk besorgen");
  await bea.goto("/");
  await expect(bea.getByTestId("overview-tasks").getByTestId("task-item").first()).toContainText("Geschenk besorgen");
  await bea.context().close();

  // Fremder Nutzer ohne Recht sieht nichts
  const strangerEmail = `fremd-${id}@example.test`;
  await inviteNamed(page, strangerEmail, `Fremd${id}`);
  const stranger = await loggedInPage(browser, strangerEmail);
  await stranger.goto(`${topicUrl}/aufgaben`);
  await expect(stranger.getByRole("heading", { name: "Nicht gefunden" })).toBeVisible();
  await stranger.goto("/");
  await expect(stranger.getByText("Tisch decken")).toHaveCount(0);
  await stranger.context().close();
});

test("Gelesene Notiz: Erledigte im Archiv unter der Liste, aufklappen, zurückholen, Sprung per Adresse", async ({ page }) => {
  test.setTimeout(120_000);
  await loginAsAdmin(page);
  await createProject(page, `E2E Aufgabenarchiv ${uid()}`);
  const projectUrl = page.url();
  // Zeilen: 3 Milch, 4 Brot, 5 Käse, 6 Gouda, 7 Eier, 11/12 Liste ganz erledigt, 14/15 nummeriert
  const noteUrl = await newNote(
    page,
    projectUrl,
    "Einkauf",
    "# Einkauf\n\n- [ ] Milch\n- [x] Brot\n- [ ] Käse\n  - [x] Gouda\n- [ ] Eier\n\nFrüher:\n\n- [x] Alt 1\n- [x] Alt 2\n\n1. [x] Erstens\n2. [ ] Zweitens",
  );
  const md = page.getByTestId("markdown");
  const top = md.locator(":scope > ul");
  const archive = md.locator(':scope > [data-task-archive="3"]');

  // Erledigte stehen eingeklappt unter ihrer Liste, nummerierte bleiben
  await expect(top.locator(":scope > li")).toHaveText([/Milch/, /Käse/, /Eier/]);
  await expect(archive.locator(":scope > summary")).toHaveText("Erledigt (1)");
  await expect(archive).not.toHaveAttribute("open");
  await expect(md.getByText("Brot")).toBeHidden();
  await expect(md.locator('[data-task-archive="6"] > summary')).toHaveText("Erledigt (1)");
  await expect(md.locator(':scope > [data-task-archive="11"] > summary')).toHaveText("Erledigt (2)");
  await expect(md.locator("ol > li")).toHaveText([/Erstens/, /Zweitens/]);

  // Aufklappen; Abhaken lässt die Zeile ins Archiv wandern, das Archiv bleibt offen
  await archive.locator(":scope > summary").click();
  await expect(md.getByText("Brot")).toBeVisible();
  await top.locator(":scope > li", { hasText: "Milch" }).getByTestId("task-checkbox").first().check();
  await expect(archive.locator(":scope > summary")).toHaveText("Erledigt (2)");
  await expect(top.locator(":scope > li")).toHaveText([/Käse/, /Eier/]);
  await expect(archive).toHaveAttribute("open", "");
  // Die nachrückende Zeile hat ihr eigenes Kästchen (kein geerbtes Häkchen)
  await expect(top.locator(":scope > li", { hasText: "Käse" }).getByTestId("task-checkbox").first()).not.toBeChecked();

  // Häkchen im Archiv wegnehmen → zurück in die Liste
  await archive.locator(":scope > ul > li", { hasText: "Brot" }).getByTestId("task-checkbox").first().uncheck();
  await expect(top.locator(":scope > li", { hasText: "Brot" })).toHaveCount(1);
  await expect(archive.locator(":scope > summary")).toHaveText("Erledigt (1)");
  await page.goto(`${noteUrl}/bearbeiten`);
  expect(await noteText(page)).toContain("- [x] Milch\n- [ ] Brot\n- [ ] Käse");

  // Sprung per Adresse auf eine erledigte Aufgabe klappt ihr Archiv auf
  await page.goto(`${noteUrl}#aufgabe-z12`);
  await expect(page.locator("#aufgabe-z12")).toBeVisible();
  await expect(page.locator("#aufgabe-z12")).toBeInViewport();
  await expect(md.locator(':scope > [data-task-archive="11"]')).toHaveAttribute("open", "");
  // … auch ohne Neuladen (hashchange), hier das Unterarchiv unter „Käse“
  await expect(page.locator("#aufgabe-z6")).toBeHidden();
  await page.evaluate(() => {
    location.hash = "#aufgabe-z6";
  });
  await expect(page.locator("#aufgabe-z6")).toBeVisible();
});

async function addMember(page: Page, projectUrl: string, label: string, email: string, role: "VIEWER" | "EDITOR") {
  await page.goto(`${projectUrl}/mitglieder`);
  await page.locator("#add-member-user").selectOption({ label: `${label} (${email})` });
  await page.locator("#add-member-role").selectOption(role);
  await page.getByRole("button", { name: "Hinzufügen" }).click();
  await expect(page.getByTestId(`member-${email}`)).toBeVisible();
}

async function projectIdOf(projectUrl: string): Promise<string> {
  const slug = new URL(projectUrl).pathname.split("/").pop()!;
  return withDb(async (c) => (await c.query<{ id: string }>(`SELECT id FROM "Project" WHERE slug = $1`, [slug])).rows[0].id);
}

test("@-Vorschläge im Editor: Mitglieder des Ortes, eindeutig einfügen; Route nur für Bearbeiter", async ({ page, browser }) => {
  test.setTimeout(120_000);
  await loginAsAdmin(page);
  const id = uid();
  const cleo = { email: `cleo-${id}@example.test`, name: `Cleo${id} Beispiel` };
  const dora = { email: `dora-${id}@example.test`, name: `Dora${id} Muster` };
  const fremd = `fremd-${id}@example.test`;
  await inviteNamed(page, cleo.email, cleo.name);
  await inviteNamed(page, dora.email, dora.name);
  await inviteNamed(page, fremd, `Fremd${id}`);
  await createProject(page, `E2E Erwähnung ${id}`);
  const projectUrl = page.url();
  await addMember(page, projectUrl, cleo.name, cleo.email, "EDITOR");
  await addMember(page, projectUrl, dora.name, dora.email, "VIEWER");

  // Im Editor: „@“ + Anfang des Namens → Liste → Auswahl fügt das eindeutige Wort ein
  await page.goto(`${projectUrl}/notizen/neu`);
  await page.getByLabel("Titel").fill("Erwähnung");
  await fillNote(page, "- [ ] Blumen gießen ");
  await typeInNote(page, `@cle`);
  const list = page.locator(".cm-tooltip-autocomplete");
  await expect(list).toBeVisible();
  await expect(list.getByRole("option")).toHaveCount(1);
  await expect(list.getByRole("option")).toContainText(cleo.name);
  await list.getByRole("option").click();
  await expectNoteText(page, `- [ ] Blumen gießen @Cleo${id} `);
  // Nur „@“: alle Mitglieder (auch Lesende), Fremde nicht
  await typeInNote(page, "und @");
  await expect(list.getByRole("option").filter({ hasText: dora.name })).toBeVisible();
  await expect(list.getByRole("option").filter({ hasText: `Fremd${id}` })).toHaveCount(0);
  await page.keyboard.press("Escape");
  await expect(list).toHaveCount(0);
  await page.getByRole("button", { name: "Anlegen" }).click();
  await expect(page.getByTestId("note-title")).toHaveText("Erwähnung");
  await page.goto(`${projectUrl}/aufgaben`);
  await expect(page.getByTestId("task-assignees")).toContainText(cleo.name);

  // Route: Bearbeiter bekommt Namen und Wörter (keine E-Mail-Adressen), Lesende 403, Fremde 404
  const pid = await projectIdOf(projectUrl);
  const api = `/api/notizen/erwaehnungen?projectId=${encodeURIComponent(pid)}`;
  const editor = await loggedInPage(browser, cleo.email);
  const ok = await editor.request.get(api);
  expect(ok.status()).toBe(200);
  const body = await ok.text();
  expect(body).toContain(`"token":"Cleo${id}"`);
  expect(body).not.toContain("@example.test");
  const viewer = await loggedInPage(browser, dora.email);
  expect((await viewer.request.get(api)).status()).toBe(403);
  const stranger = await loggedInPage(browser, fremd);
  expect((await stranger.request.get(api)).status()).toBe(404);
  for (const p of [editor, viewer, stranger]) await p.context().close();
});

test.describe("Mobil", () => {
  const pixel = devices["Pixel 7"];
  test.use({ viewport: { width: 360, height: 740 }, userAgent: pixel.userAgent, deviceScaleFactor: pixel.deviceScaleFactor, isMobile: true, hasTouch: true });

  test("Reiter Aufgaben erreichbar, Häkchen tippbar, kein waagerechtes Scrollen", async ({ page }) => {
    await loginAsAdmin(page);
    await createProject(page, `E2E Aufgaben mobil ${uid()}`);
    const projectUrl = page.url();
    await newNote(page, projectUrl, "Liste mit einem sehr langen Titel, der am Handy umbrechen muss", "- [ ] Ein sehr langer Aufgabentext ohne Ende damit er umbrechen muss bis @Freitag\n- [ ] Kurz");
    const tab = page.getByRole("navigation", { name: "Bereiche" }).getByRole("link", { name: "Aufgaben", exact: true });
    await tab.scrollIntoViewIfNeeded();
    await tab.tap();
    await expect(page).toHaveURL(`${projectUrl}/aufgaben`);
    await expect(page.getByTestId("task-item")).toHaveCount(2);
    const m = await page.evaluate(() => ({ sw: document.documentElement.scrollWidth, cw: document.documentElement.clientWidth }));
    expect(m.sw).toBeLessThanOrEqual(m.cw);
    const link = page.getByTestId("task-note-link").first();
    expect((await link.boundingBox())!.height).toBeGreaterThanOrEqual(44);
    await page.screenshot({ path: test.info().outputPath("aufgaben-mobil.png"), fullPage: true });
    await page.getByTestId("task-item").filter({ hasText: "Kurz" }).getByTestId("task-checkbox").tap();
    await expect(page.getByTestId("task-item")).toHaveCount(1);
  });

  test("@-Vorschlag per Tippen auswählen", async ({ page }) => {
    await loginAsAdmin(page);
    await createProject(page, `E2E Erwähnung mobil ${uid()}`);
    const projectUrl = page.url();
    await page.goto(`${projectUrl}/notizen/neu`);
    await fillNote(page, "- [ ] Anrufen ");
    await typeInNote(page, "@e2e");
    const option = page.locator(".cm-tooltip-autocomplete").getByRole("option").first();
    await expect(option).toBeVisible();
    expect((await option.boundingBox())!.height).toBeGreaterThanOrEqual(44);
    await option.tap();
    await expectNoteText(page, "- [ ] Anrufen @e2e-admin ");
  });
});
